import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActivityService } from '../../modules/activity/activity.service.js';
import { Backup, BackupStorage } from '../../modules/backups/entities.js';
import { AlertsService } from '../../modules/monitoring/alerts.service.js';
import { Server } from '../../modules/servers/entities.js';
import type { BackupFolderJob } from '../jobs.js';
import { PlaybookRuns } from './playbook-runs.js';

/**
 * backup.folder: sets up, or takes down, a server folder storage's folder
 * on its server with backup_folder (T-092's playbook). Set up, the storage
 * takes the path the playbook gives and is `ready`; taken down, it goes,
 * with its backups' rows. A run that fails leaves it `failed`.
 */
@Injectable()
export class BackupFolder {
  constructor(
    private readonly dataSource: DataSource,
    private readonly runs: PlaybookRuns,
    private readonly alerts: AlertsService,
    private readonly activity: ActivityService,
  ) {}

  async run(job: BackupFolderJob): Promise<void> {
    const { storageId, runId, state } = job;
    const claimed = await this.runs.claim(runId);
    if (!claimed) return;
    const db = this.dataSource.manager;
    const storage = await db.findOneBy(BackupStorage, { id: storageId });
    const server =
      storage?.serverId &&
      (await db.findOneBy(Server, { id: storage.serverId }));
    if (!storage || !server || storage.runId !== runId) {
      await this.runs.finish(runId, { ok: false, unreachable: false });
      return;
    }

    const outcome = await this.runs.execute(
      runId,
      server,
      'backup_folder',
      () => ({
        zill_state: state,
        zill_backup_folder: storage.folder,
        ...(state === 'present'
          ? { zill_sftp_public_key: storage.publicKey }
          : { zill_delete_backups: job.deleteBackups === true }),
      }),
    );
    const path = outcome.result?.path;
    const ok =
      outcome.ok &&
      (state === 'absent' ||
        (typeof path === 'string' && path.startsWith('/')));
    await this.runs.finish(runId, { ...outcome, ok });

    if (ok && state === 'absent') {
      // Its backups went with the folder, or were left there for the user.
      const backups = await db.find(Backup, {
        where: { storageId },
        select: { id: true },
      });
      await this.dataSource.transaction(async (manager) => {
        await manager.delete(Backup, { storageId });
        await manager.delete(BackupStorage, { id: storageId, runId });
      });
      for (const { id } of backups)
        await this.activity.changed(storage.teamId, { kind: 'backup', id });
    } else
      // Only if no later request took the storage over meanwhile.
      await db.update(
        BackupStorage,
        { id: storageId, runId },
        ok ? { status: 'ready', path: path as string } : { status: 'failed' },
      );
    if (!ok) await this.alerts.runFailed(runId);
    await this.activity.changed(storage.teamId, {
      kind: 'backup_storage',
      id: storageId,
    });
  }
}
