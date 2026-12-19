import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import type { Response } from 'express';
import { DataSource, ILike, Repository } from 'typeorm';
import { contains, type Page, paging } from '../../common/pagination.js';
import { ENGINE_QUEUE } from '../../engine/engine.module.js';
import {
  INSTANCE_BACKUP,
  INSTANCE_RESTORE,
  type InstanceBackupJob,
  type InstanceRestoreJob,
} from '../../engine/jobs.js';
import { ActivityService } from '../activity/activity.service.js';
import { Instance } from '../instances/entities.js';
import { lockReadyServer } from '../instances/server-ready.js';
import { instanceLink } from '../instances/views.js';
import { Run } from '../servers/entities.js';
import type { BackupDto, BackupsQuery, DownloadDto } from './dto.js';
import { Backup, Restore } from './entities.js';
import type { BackupFile } from './storage.js';
import { BackupStores, newBackupKey, notReady, storageOf } from './stores.js';

const INSTANCE_ID = /^[a-z0-9]{8}$/;

export const toBackup = (b: Backup): BackupDto => ({
  id: b.id,
  instanceId: b.instanceId,
  name: b.sourceName,
  hostname: b.sourceHostname,
  storageId: b.storageId,
  storageName: b.storage.name,
  kind: b.kind,
  status: b.status,
  runId: b.runId,
  databaseBytes: b.databaseBytes === null ? null : Number(b.databaseBytes),
  filestoreBytes: b.filestoreBytes === null ? null : Number(b.filestoreBytes),
  createdAt: b.createdAt,
});

@Injectable()
export class BackupsService {
  constructor(
    @InjectRepository(Backup) private readonly backups: Repository<Backup>,
    @InjectQueue(ENGINE_QUEUE) private readonly queue: Queue,
    private readonly dataSource: DataSource,
    private readonly stores: BackupStores,
    private readonly activity: ActivityService,
  ) {}

  /** Newest first; `q` searches the source host name. Filters apply before counting. */
  async list(teamId: string, query: BackupsQuery): Promise<Page<BackupDto>> {
    const { instanceId, status, q } = query;
    const where = {
      teamId,
      ...(instanceId ? { instanceId } : {}),
      ...(status ? { status } : {}),
    };
    const [rows, total] = await this.backups.findAndCount({
      // q matches the instance's name or host name, as they were.
      where: q
        ? [
            { ...where, sourceName: ILike(contains(q)) },
            { ...where, sourceHostname: ILike(contains(q)) },
          ]
        : where,
      relations: { storage: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      ...paging(query),
    });
    return { rows: rows.map(toBackup), total };
  }

  /** One instance's backups; 404 for another team's instance. */
  async listOfInstance(
    teamId: string,
    instanceId: string,
    query: BackupsQuery,
  ): Promise<Page<BackupDto>> {
    const exists =
      INSTANCE_ID.test(instanceId) &&
      (await this.dataSource.manager.existsBy(Instance, {
        id: instanceId,
        teamId,
      }));
    if (!exists) throw new NotFoundException('Instance not found');
    query.instanceId = instanceId;
    return this.list(teamId, query);
  }

  /** A backup of an instance to its storage, made now (or by the schedule, T-031). */
  async backUp(
    teamId: string,
    instanceId: string,
    userId: string | null,
    kind: 'manual' | 'scheduled' = 'manual',
  ): Promise<BackupDto> {
    const { backup, instance } = await this.dataSource.transaction(
      async (manager) => {
        const instance = INSTANCE_ID.test(instanceId)
          ? await manager.findOneBy(Instance, { id: instanceId, teamId })
          : null;
        if (!instance) throw new NotFoundException('Instance not found');
        const storage = await storageOf(manager, instance);
        if (!storage)
          throw new ConflictException('Add a backup storage to the team first');
        const problem = notReady(storage);
        if (problem) throw new ConflictException(problem);
        // A stopped instance's database and filestore are as it left them (T-089).
        if (instance.status !== 'running' && instance.status !== 'stopped')
          throw new ConflictException(
            'Only a running or stopped instance can be backed up',
          );
        await lockReadyServer(manager, instance.serverId);

        const run = await manager.save(
          manager.create(Run, {
            serverId: instance.serverId,
            playbook: 'instance_backup',
            status: 'queued',
            createdBy: userId,
          }),
        );
        const backup = await manager.save(
          manager.create(Backup, {
            teamId,
            instanceId: instance.id,
            sourceInstanceId: instance.id,
            sourceName: instance.name,
            sourceHostname: instance.hostname,
            storageId: storage.id,
            kind,
            key: newBackupKey(storage, teamId, instance.id),
            status: 'queued',
            runId: run.id,
            createdBy: userId,
          }),
        );
        backup.storage = storage;
        return { backup, instance };
      },
    );
    const job: InstanceBackupJob = {
      backupId: backup.id,
      runId: backup.runId as string,
    };
    await this.enqueue(INSTANCE_BACKUP, job, job.runId);
    await this.activity.record({
      teamId,
      kind: 'backup.queued',
      message: `${kind === 'scheduled' ? 'Scheduled backup' : 'Backup'} of ${instance.name} queued`,
      link: `${instanceLink(teamId, instance.id)}/backups`,
      instanceId: instance.id,
      serverId: instance.serverId,
      actorId: userId,
    });
    return toBackup(backup);
  }

  async restore(
    teamId: string,
    backupId: string,
    instanceId: string,
    confirm: string,
    userId: string,
  ) {
    const queued = await this.dataSource.transaction(async (manager) => {
      const backup = await manager.findOne(Backup, {
        where: { id: backupId, teamId },
        relations: { storage: true },
      });
      if (!backup) throw new NotFoundException('Backup not found');
      if (backup.status !== 'success')
        throw new ConflictException('Only a finished backup can be restored');
      // Read from the backup's own storage, wherever the instance backs up now.
      const problem = notReady(backup.storage);
      if (problem) throw new ConflictException(problem);
      const instance = await manager.findOne(Instance, {
        where: { id: instanceId, teamId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!instance) throw new NotFoundException('Instance not found');
      if (confirm !== instance.hostname)
        throw new BadRequestException(
          "Type the instance's host name to confirm the restore",
        );
      if (instance.production && backup.sourceInstanceId !== instance.id)
        throw new ConflictException(
          'A production instance only takes its own backups',
        );
      if (instance.status === 'removing')
        throw new ConflictException('This instance is being removed');
      if (!instance.currentUpdateId)
        throw new ConflictException(
          'This instance has no database yet: run Update now first',
        );
      const [busy] = (await manager.query(
        `SELECT 1 FROM runs r WHERE r.status IN ('queued', 'running') AND r.id IN (
           SELECT run_id FROM updates WHERE instance_id = $1
           UNION ALL SELECT run_id FROM settings_versions WHERE instance_id = $1
           UNION ALL SELECT restart_run_id FROM instances WHERE id = $1)
         LIMIT 1`,
        [instance.id],
      )) as unknown[];
      if (busy)
        throw new ConflictException(
          'An update, a settings change or a restart of this instance is queued or running: restore once it finishes',
        );
      await lockReadyServer(manager, instance.serverId);
      const run = await manager.save(
        manager.create(Run, {
          serverId: instance.serverId,
          playbook: 'instance_restore',
          status: 'queued',
          createdBy: userId,
        }),
      );
      // For the instance's History (T-121): a run alone doesn't name its instance.
      await manager.insert(Restore, {
        instanceId: instance.id,
        backupId: backup.id,
        runId: run.id,
        createdBy: userId,
      });
      return { run, backup, instance };
    });
    const { run, backup, instance } = queued;
    const job: InstanceRestoreJob = { backupId, instanceId, runId: run.id };
    await this.enqueue(INSTANCE_RESTORE, job, run.id);
    await this.activity.record({
      teamId,
      kind: 'restore.queued',
      message: `Restore into ${instance.name} queued, from a backup of ${backup.sourceName}`,
      link: `${instanceLink(teamId, instance.id)}/backups`,
      instanceId,
      // The backup's instance, so its feed shows its copy going elsewhere.
      relatedInstanceId:
        backup.sourceInstanceId === instanceId ? null : backup.sourceInstanceId,
      serverId: instance.serverId,
      actorId: userId,
    });
    return { runId: run.id };
  }

  /**
   * S3: pre-signed links, valid 15 minutes. SFTP and server folders: the
   * API's own paths, which stream each file through it (decision 0011,
   * point 10).
   */
  async download(teamId: string, backupId: string): Promise<DownloadDto> {
    const backup = await this.finished(teamId, backupId);
    if (backup.storage.kind === 's3')
      return {
        ...(await this.stores.links(backup.storage, backup.key)),
        streamed: false,
      };
    const path = (file: BackupFile) =>
      `/teams/${teamId}/backups/${backup.id}/files/${file}`;
    return {
      database: path('database.dump'),
      filestore: path('filestore.tar.gz'),
      expiresInSeconds: null,
      streamed: true,
    };
  }

  /**
   * Streams one of an SFTP or server folder backup's files to `out`. The
   * headers go out with its first byte, so a storage that fails at once
   * answers a JSON error; one that fails later cuts the download short.
   */
  async file(
    teamId: string,
    backupId: string,
    file: BackupFile,
    out: Response,
  ): Promise<void> {
    const backup = await this.finished(teamId, backupId);
    if (backup.storage.kind === 's3')
      throw new ConflictException(
        "This backup's storage gives download links: GET …/download",
      );
    const size =
      file === 'database.dump' ? backup.databaseBytes : backup.filestoreBytes;
    const stamp = backup.key.split('/').at(-1) ?? 'backup';
    try {
      await this.stores.stream(backup.storage, backup.key, file, out, () =>
        out.writeHead(200, {
          'Content-Type':
            file === 'database.dump'
              ? 'application/octet-stream'
              : 'application/gzip',
          'Content-Disposition': `attachment; filename="${backup.sourceName}-${stamp}-${file}"`,
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
          ...(size !== null && { 'Content-Length': size }),
        }),
      );
    } catch (error) {
      if (!out.headersSent)
        throw new ServiceUnavailableException((error as Error).message);
      out.destroy(); // the client sees an incomplete download
      return;
    }
    out.end();
  }

  /** A finished backup of the team, with its storage. */
  private async finished(teamId: string, backupId: string) {
    const backup = await this.backups.findOne({
      where: { id: backupId, teamId },
      relations: { storage: true },
    });
    if (!backup) throw new NotFoundException('Backup not found');
    if (backup.status !== 'success')
      throw new ConflictException('This backup has not finished');
    return backup;
  }

  private async enqueue(
    name: string,
    data: InstanceBackupJob | InstanceRestoreJob,
    runId: string,
  ) {
    try {
      await this.queue.add(name, data, {
        jobId: runId,
        attempts: 1,
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
    } catch {
      // Without a job the run would wait forever: record why it failed instead.
      await this.dataSource.manager.update(Run, runId, {
        status: 'failed',
        log: 'Could not queue the job. Is Redis running?',
      });
      throw new ServiceUnavailableException(
        'Could not queue the job. Try again.',
      );
    }
  }
}
