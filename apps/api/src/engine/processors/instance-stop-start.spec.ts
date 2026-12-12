import type { DataSource } from 'typeorm';
import type { ActivityService } from '../../modules/activity/activity.service.js';
import { Instance } from '../../modules/instances/entities.js';
import { Server } from '../../modules/servers/entities.js';
import { Team } from '../../modules/teams/entities.js';
import { InstanceStopStart } from './instance-stop-start.js';
import type { PlaybookOutcome, PlaybookRuns } from './playbook-runs.js';

// instance.stop and instance.start without a server: the playbook run is a
// stub, so this checks the variables, the status left and what is recorded.
describe('InstanceStopStart', () => {
  let instance: Record<string, unknown>;
  let outcome: PlaybookOutcome;
  let playbook: string | undefined;
  let vars: Record<string, unknown> | undefined;
  let query: ReturnType<typeof vi.fn>;
  let runs: Record<string, ReturnType<typeof vi.fn>>;
  let activity: Record<string, ReturnType<typeof vi.fn>>;
  let job: InstanceStopStart;

  const statusSet = () =>
    query.mock.calls.find(([sql]) =>
      String(sql).startsWith('UPDATE instances SET status'),
    )?.[1];

  beforeEach(() => {
    instance = {
      id: 'shop0001',
      teamId: 'team-1',
      name: 'shop',
      serverId: 'server-1',
      status: 'running',
      httpPort: 8100,
      geventPort: 8101,
      hostname: 'shop.zill.test',
      restartRunId: 'run-1',
    };
    outcome = { ok: true, unreachable: false };
    playbook = vars = undefined;
    const manager = {
      findOneBy: vi.fn((entity: unknown, where: Record<string, unknown>) => {
        if (entity === Instance)
          return Promise.resolve(
            where.id === instance.id &&
              where.restartRunId === instance.restartRunId
              ? instance
              : null,
          );
        if (entity === Server) return Promise.resolve({ id: 'server-1' });
        if (entity === Team)
          return Promise.resolve({ id: 'team-1', tls: 'letsencrypt' });
        return Promise.resolve(null);
      }),
      findBy: vi.fn(() =>
        Promise.resolve([
          {
            name: 'www.acme.test',
            main: false,
            redirect: true,
            createdAt: new Date(2),
          },
          {
            name: 'shop.zill.test',
            main: true,
            redirect: false,
            createdAt: new Date(1),
          },
        ]),
      ),
    };
    query = vi.fn(() => Promise.resolve([]));
    runs = {
      claim: vi.fn(() => Promise.resolve({ actorId: 'user-1' })),
      execute: vi.fn(
        async (
          _runId: string,
          _server: unknown,
          name: string,
          prepare: () => Record<string, unknown>,
        ) => {
          playbook = name;
          vars = prepare();
          return outcome;
        },
      ),
      finish: vi.fn(() => Promise.resolve()),
    };
    activity = {
      changed: vi.fn(() => Promise.resolve()),
      record: vi.fn(() => Promise.resolve({})),
    };
    job = new InstanceStopStart(
      { manager, query } as unknown as DataSource,
      runs as unknown as PlaybookRuns,
      activity as unknown as ActivityService,
    );
  });

  it('stops with instance_stop and every domain, then is stopped', async () => {
    await job.stop({ instanceId: 'shop0001', runId: 'run-1' });

    expect(playbook).toBe('instance_stop');
    expect(vars).toEqual({
      zill_instance_id: 'shop0001',
      zill_http_port: 8100,
      zill_gevent_port: 8101,
      zill_hostname: 'shop.zill.test',
      zill_domains: [
        { name: 'shop.zill.test', redirect: false },
        { name: 'www.acme.test', redirect: true },
      ],
      zill_tls: 'letsencrypt',
    });
    expect(statusSet()).toEqual(['shop0001', 'stopped']);
    expect(activity.changed).toHaveBeenCalledWith('team-1', {
      kind: 'instance',
      id: 'shop0001',
    });
    expect(activity.record).toHaveBeenCalledWith({
      teamId: 'team-1',
      kind: 'instance.stopped',
      message: 'Stop of shop succeeded',
      link: '/teams/team-1/instances/shop0001',
      instanceId: 'shop0001',
      serverId: 'server-1',
      actorId: 'user-1',
    });
  });

  it('leaves the status after a failed stop', async () => {
    outcome = { ok: false, unreachable: false };
    await job.stop({ instanceId: 'shop0001', runId: 'run-1' });

    expect(statusSet()).toBeUndefined();
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'instance.stop_failed',
        message: 'Stop of shop failed',
      }),
    );
  });

  it('starts with instance_start, running even when Odoo did not answer', async () => {
    instance.status = 'stopped';
    outcome = { ok: false, unreachable: false };
    await job.start({ instanceId: 'shop0001', runId: 'run-1' });

    expect(playbook).toBe('instance_start');
    expect(statusSet()).toEqual(['shop0001', 'running']);
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'instance.start_failed',
        message: 'Start of shop failed',
      }),
    );
  });

  it('leaves a running instance as it was after a failed start', async () => {
    outcome = { ok: false, unreachable: false };
    await job.start({ instanceId: 'shop0001', runId: 'run-1' });

    expect(statusSet()).toBeUndefined();
  });

  it('stays stopped when the server could not be reached', async () => {
    instance.status = 'stopped';
    outcome = { ok: false, unreachable: true };
    await job.start({ instanceId: 'shop0001', runId: 'run-1' });

    expect(statusSet()).toBeUndefined();
  });

  it('runs nothing on an instance being removed', async () => {
    instance.status = 'removing';
    await job.stop({ instanceId: 'shop0001', runId: 'run-1' });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(
      'UPDATE runs SET log = log || $2 WHERE id = $1',
      [
        'run-1',
        'Zillsh: the instance is being removed, so this stop did not run.\n',
      ],
    );
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'instance.stop_failed' }),
    );
  });

  it('runs nothing for a run that is not the instance’s latest', async () => {
    await job.start({ instanceId: 'shop0001', runId: 'run-0' });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(runs.finish).toHaveBeenCalledWith('run-0', {
      ok: false,
      unreachable: false,
    });
    expect(activity.record).not.toHaveBeenCalled();
  });
});
