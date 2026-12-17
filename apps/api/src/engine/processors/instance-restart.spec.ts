import type { DataSource } from 'typeorm';
import type { ActivityService } from '../../modules/activity/activity.service.js';
import { Instance } from '../../modules/instances/entities.js';
import type { LoginKeys } from '../../modules/login-links/login-keys.js';
import { SecretBox } from '../../modules/secrets/secret-box.js';
import { Server } from '../../modules/servers/entities.js';
import { Team } from '../../modules/teams/entities.js';
import { InstanceConfigure } from './instance-configure.js';
import type { PlaybookOutcome, PlaybookRuns } from './playbook-runs.js';

// instance.restart without a server: the playbook run is a stub, so this checks
// what the job passes to instance_configure and what it records.
const LOGIN_KEY = 'A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=';
/** What a run reported of odoo.conf: Zillsh's lines and login_ready. */
const RECORD_CONF = expect.stringMatching(
  /^UPDATE instances SET managed_conf = coalesce\(\$2, managed_conf\),\s+login_ready = coalesce\(\$3, login_ready\) WHERE id = \$1$/,
);

describe('InstanceConfigure.restart', () => {
  const box = new SecretBox(Buffer.alloc(32, 7));
  let instance: Record<string, unknown>;
  let outcome: PlaybookOutcome;
  let vars: Record<string, unknown> | undefined;
  let query: ReturnType<typeof vi.fn>;
  let managerQuery: ReturnType<typeof vi.fn>;
  let runs: Record<string, ReturnType<typeof vi.fn>>;
  let activity: Record<string, ReturnType<typeof vi.fn>>;
  let job: InstanceConfigure;

  beforeEach(() => {
    instance = {
      id: 'shop0001',
      teamId: 'team-1',
      name: 'shop',
      serverId: 'server-1',
      status: 'running',
      production: false,
      odooVersion: '17.0',
      httpPort: 8100,
      geventPort: 8101,
      hostname: 'shop.zill.test',
      restartRunId: 'run-1',
    };
    outcome = {
      ok: true,
      unreachable: false,
      result: {
        odoo_conf_managed: 'db_name = shop0001',
        login_ready: true,
        domains: [
          {
            name: 'shop.zill.test',
            certificate: 'issued',
            expires_at: '2027-03-01T00:00:00Z',
            error: null,
          },
          // instance_configure asks for none: never recorded over a failed one.
          { name: 'www.acme.test', certificate: 'none', error: null },
        ],
      },
    };
    vars = undefined;
    const applied: Record<string, { kind: string; text: string }> = {
      odoo_conf: {
        kind: 'odoo_conf',
        text: box.encrypt('workers = 2\nsmtp_password = secret\n'),
      },
      requirements: { kind: 'requirements', text: 'tabulate==0.9.0\n' },
    };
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
          return Promise.resolve({ id: 'team-1', tls: 'none' });
        return Promise.resolve(null);
      }),
      findOne: vi.fn((_entity: unknown, options: { where: { kind: string } }) =>
        Promise.resolve(applied[options.where.kind] ?? null),
      ),
      // The instance's domains.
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
      query: (managerQuery = vi.fn(() => Promise.resolve([]))),
    };
    query = vi.fn(() => Promise.resolve([]));
    runs = {
      claim: vi.fn(() => Promise.resolve({ actorId: 'user-1' })),
      execute: vi.fn(
        async (
          _runId: string,
          _server: unknown,
          playbook: string,
          prepare: () =>
            Promise<Record<string, unknown>> | Record<string, unknown>,
        ) => {
          expect(playbook).toBe('instance_configure');
          vars = await prepare();
          return outcome;
        },
      ),
      finish: vi.fn(() => Promise.resolve()),
    };
    activity = {
      changed: vi.fn(() => Promise.resolve()),
      record: vi.fn(() => Promise.resolve({})),
    };
    job = new InstanceConfigure(
      { manager, query } as unknown as DataSource,
      runs as unknown as PlaybookRuns,
      box,
      activity as unknown as ActivityService,
      { publicKey: () => Promise.resolve(LOGIN_KEY) } as unknown as LoginKeys,
    );
  });

  it('runs instance_configure with both applied files, then records instance.restarted', async () => {
    await job.restart({ instanceId: 'shop0001', runId: 'run-1' });

    expect(vars).toEqual({
      zill_instance_id: 'shop0001',
      zill_odoo_version: '17.0',
      zill_http_port: 8100,
      zill_gevent_port: 8101,
      zill_hostname: 'shop.zill.test',
      // Every domain, main first: without them the site serves the main one alone.
      zill_domains: [
        { name: 'shop.zill.test', redirect: false },
        { name: 'www.acme.test', redirect: true },
      ],
      zill_tls: 'none',
      zill_mail_catcher: true,
      // smtp_* stays out while mail is caught, as for any run.
      zill_odoo_conf: 'workers = 2\n',
      zill_requirements: 'tabulate==0.9.0\n',
      // Every restart passes Zillsh's login key (M22).
      zill_login_public_key: LOGIN_KEY,
    });
    expect(runs.finish).toHaveBeenCalledWith('run-1', outcome);
    // Only the issued certificate is recorded.
    expect(managerQuery).toHaveBeenCalledTimes(1);
    expect(managerQuery.mock.calls[0][1]).toEqual([
      'shop0001',
      'shop.zill.test',
      new Date('2027-03-01T00:00:00Z'),
    ]);
    expect(activity.changed).toHaveBeenCalledWith('team-1', {
      kind: 'domains',
      id: 'shop0001',
    });
    // Its odoo.conf has the login lines now.
    expect(query).toHaveBeenCalledWith(RECORD_CONF, [
      'shop0001',
      'db_name = shop0001',
      true,
    ]);
    expect(activity.changed).toHaveBeenCalledWith('team-1', {
      kind: 'instance',
      id: 'shop0001',
    });
    expect(activity.record).toHaveBeenCalledWith({
      teamId: 'team-1',
      kind: 'instance.restarted',
      message: 'Restart of shop succeeded',
      link: '/teams/team-1/instances/shop0001',
      instanceId: 'shop0001',
      serverId: 'server-1',
      actorId: 'user-1',
    });
  });

  it('stores login_ready false when the run reports it false or not at all', async () => {
    for (const reported of [false, undefined]) {
      query.mockClear();
      outcome = {
        ok: true,
        unreachable: false,
        result: {
          odoo_conf_managed: 'db_name = shop0001',
          login_ready: reported,
        },
      };
      await job.restart({ instanceId: 'shop0001', runId: 'run-1' });
      expect(query).toHaveBeenCalledWith(RECORD_CONF, [
        'shop0001',
        'db_name = shop0001',
        false,
      ]);
    }
  });

  it('records instance.restart_failed when the run fails, and keeps the managed lines and login_ready', async () => {
    outcome = { ok: false, unreachable: false };
    await job.restart({ instanceId: 'shop0001', runId: 'run-1' });

    // The playbook put the previous odoo.conf back: what Zillsh knew of it holds.
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('UPDATE instances'),
      expect.anything(),
    );
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'instance.restart_failed',
        message: 'Restart of shop failed',
        actorId: 'user-1',
      }),
    );
  });

  it('does not run on an instance being removed, and fails its run', async () => {
    instance.status = 'removing';
    await job.restart({ instanceId: 'shop0001', runId: 'run-1' });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(runs.finish).toHaveBeenCalledWith('run-1', {
      ok: false,
      unreachable: false,
    });
    expect(query).toHaveBeenCalledWith(
      'UPDATE runs SET log = log || $2 WHERE id = $1',
      [
        'run-1',
        'Zillsh: the instance is being removed, so it was not restarted.\n',
      ],
    );
    expect(activity.record).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'instance.restart_failed' }),
    );
  });

  it('does not start a stopped instance', async () => {
    instance.status = 'stopped';
    await job.restart({ instanceId: 'shop0001', runId: 'run-1' });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(
      'UPDATE runs SET log = log || $2 WHERE id = $1',
      ['run-1', 'Zillsh: the instance is stopped, so it was not restarted.\n'],
    );
  });

  it('runs nothing for a run that is not the instance’s latest restart', async () => {
    await job.restart({ instanceId: 'shop0001', runId: 'run-0' });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(runs.finish).toHaveBeenCalledWith('run-0', {
      ok: false,
      unreachable: false,
    });
    expect(activity.record).not.toHaveBeenCalled();
  });

  it('does nothing when the run was already claimed', async () => {
    runs.claim.mockResolvedValue(null);
    await job.restart({ instanceId: 'shop0001', runId: 'run-1' });

    expect(runs.execute).not.toHaveBeenCalled();
    expect(runs.finish).not.toHaveBeenCalled();
  });
});
