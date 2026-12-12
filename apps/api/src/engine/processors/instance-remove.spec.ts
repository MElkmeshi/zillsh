import type { DataSource } from 'typeorm';
import type { ActivityService } from '../../modules/activity/activity.service.js';
import { Backup } from '../../modules/backups/entities.js';
import { Instance } from '../../modules/instances/entities.js';
import type { AlertsService } from '../../modules/monitoring/alerts.service.js';
import { Server } from '../../modules/servers/entities.js';
import type { InstanceBackup } from './backup-jobs.js';
import { InstanceRemove, keptParts } from './instance-jobs.js';
import type { PlaybookOutcome, PlaybookRuns } from './playbook-runs.js';

// instance.remove's choices (T-089) without a server: the playbook runs and
// the final backup are stubs.
describe('InstanceRemove with choices', () => {
  let outcome: PlaybookOutcome;
  let backupStatus: string;
  let vars: Record<string, unknown> | undefined;
  let query: ReturnType<typeof vi.fn>;
  let runs: Record<string, ReturnType<typeof vi.fn>>;
  let activity: Record<string, ReturnType<typeof vi.fn>>;
  let backups: Record<string, ReturnType<typeof vi.fn>>;
  let manager: Record<string, ReturnType<typeof vi.fn>>;
  let job: InstanceRemove;

  beforeEach(() => {
    outcome = {
      ok: true,
      unreachable: false,
      result: {
        kept_database: 'zill_shop0001_removed_20261213',
        kept_filestore: '/opt/zill/removed/shop0001-20261213/filestore',
      },
    };
    backupStatus = 'success';
    vars = undefined;
    const instance = {
      id: 'shop0001',
      teamId: 'team-1',
      name: 'shop',
      serverId: 'server-1',
      hostname: 'shop.zill.test',
      status: 'removing',
    };
    manager = {
      findOneBy: vi.fn((entity: unknown) => {
        if (entity === Instance) return Promise.resolve(instance);
        if (entity === Server) return Promise.resolve({ id: 'server-1' });
        if (entity === Backup)
          return Promise.resolve({
            id: 'backup-1',
            runId: 'run-b',
            status: backupStatus,
          });
        return Promise.resolve(null);
      }),
      delete: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
    };
    query = vi.fn(() => Promise.resolve([]));
    runs = {
      claim: vi.fn(() => Promise.resolve({ actorId: 'user-1' })),
      execute: vi.fn(
        (
          _runId: string,
          _server: unknown,
          _playbook: string,
          prepare: () => Record<string, unknown>,
        ) => {
          vars = prepare();
          return Promise.resolve(outcome);
        },
      ),
      finish: vi.fn(() => Promise.resolve()),
    };
    activity = {
      changed: vi.fn(() => Promise.resolve()),
      record: vi.fn(() => Promise.resolve({})),
    };
    backups = {
      run: vi.fn(() => Promise.resolve()),
      deleteOf: vi.fn(() => Promise.resolve(3)),
    };
    job = new InstanceRemove(
      { manager, query } as unknown as DataSource,
      runs as unknown as PlaybookRuns,
      { runFailed: vi.fn() } as unknown as AlertsService,
      activity as unknown as ActivityService,
      backups as unknown as InstanceBackup,
    );
  });

  it('passes nothing new without choices', async () => {
    outcome = { ok: true, unreachable: false, result: {} };
    await job.run({ instanceId: 'shop0001', runId: 'run-1' });

    expect(vars).toEqual({
      zill_instance_id: 'shop0001',
      zill_hostname: 'shop.zill.test',
    });
    expect(backups.run).not.toHaveBeenCalled();
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'instance.removed',
        message: 'shop removed',
      }),
    );
  });

  it('takes the final backup first, keeps what was asked and names it', async () => {
    await job.run({
      instanceId: 'shop0001',
      runId: 'run-1',
      keepDatabase: true,
      keepFilestore: true,
      finalBackupId: 'backup-1',
      statusBefore: 'running',
    });

    expect(backups.run).toHaveBeenCalledWith({
      backupId: 'backup-1',
      runId: 'run-b',
    });
    expect(vars).toEqual({
      zill_instance_id: 'shop0001',
      zill_hostname: 'shop.zill.test',
      zill_keep_database: true,
      zill_keep_filestore: true,
    });
    expect(manager.delete).toHaveBeenCalledWith(Instance, 'shop0001');
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'instance.removed',
        message:
          'shop removed; database kept as zill_shop0001_removed_20261213, owned by postgres; filestore kept in /opt/zill/removed/shop0001-20261213/filestore, owned by root',
      }),
    );
  });

  it('stops when the final backup fails, and puts the status back', async () => {
    backupStatus = 'failed';
    await job.run({
      instanceId: 'shop0001',
      runId: 'run-1',
      finalBackupId: 'backup-1',
      statusBefore: 'stopped',
    });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
    expect(runs.finish).toHaveBeenCalledWith('run-1', {
      ok: false,
      unreachable: false,
    });
    expect(query).toHaveBeenCalledWith(
      'UPDATE runs SET log = log || $2 WHERE id = $1',
      [
        'run-1',
        'Zillsh: the final backup failed, so shop was not removed. It stays as it was.\n',
      ],
    );
    expect(query).toHaveBeenCalledWith(expect.stringContaining('SET status'), [
      'shop0001',
      'run-1',
      'stopped',
    ]);
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'instance.removal_failed' }),
    );
  });

  it('deletes the backups after a successful removal, before the instance goes', async () => {
    outcome = { ok: true, unreachable: false, result: {} };
    await job.run({
      instanceId: 'shop0001',
      runId: 'run-1',
      deleteBackups: true,
    });

    expect(backups.deleteOf).toHaveBeenCalledWith('shop0001', 'team-1');
    expect(backups.deleteOf.mock.invocationCallOrder[0]).toBeLessThan(
      manager.delete.mock.invocationCallOrder[0],
    );
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'shop removed; its 3 backup(s) deleted',
      }),
    );
  });

  it('keeps the backups when the removal fails', async () => {
    outcome = { ok: false, unreachable: false };
    await job.run({
      instanceId: 'shop0001',
      runId: 'run-1',
      deleteBackups: true,
    });

    expect(backups.deleteOf).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('reads only kept names from the result', () => {
    expect(keptParts(undefined)).toEqual([]);
    expect(keptParts({ kept_database: null, kept_filestore: null })).toEqual(
      [],
    );
  });
});
