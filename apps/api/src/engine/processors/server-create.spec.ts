import { getQueueToken } from '@nestjs/bullmq';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { resetDatabase } from '../../../test/app.js';
import { loadConfig } from '../../config/config.js';
import { databaseOptions } from '../../config/database.js';
import {
  type CloudProvider,
  type MachineState,
  type NewMachine,
  ProviderError,
  type ProviderKind,
} from '../../modules/integrations/cloud-provider.js';
import { CloudProviders } from '../../modules/integrations/cloud-providers.js';
import { SecretBox } from '../../modules/secrets/secret-box.js';
import { Run, Server } from '../../modules/servers/entities.js';
import { Team } from '../../modules/teams/entities.js';
import { ENGINE_QUEUE } from '../engine.module.js';
import { SERVER_BOOTSTRAP } from '../jobs.js';
import { SshExec } from '../ssh/ssh-exec.js';
import { SshTools } from '../ssh/ssh-tools.js';
import { EngineWorkersModule } from './engine-workers.module.js';
import { ServerCreate } from './server-create.js';

// The server.create job against a provider and SSH that are stand-ins: no
// network, no cloudserver. The module is compiled, never started, so no worker
// takes the bootstrap job it queues. server-create-cloud.spec.ts runs it for
// real, against the fake APIs and cloudserver.
const TOKEN = 'the-team-token';
const IP = '192.0.2.10';

/** A provider that keeps its machines in memory and counts every create. */
class StandIn implements CloudProvider {
  readonly calls: string[] = [];
  readonly userData: string[] = [];
  readonly machines = new Map<string, number>(); // id → times read
  refuseMachine: string | null = null;
  /** Its machines exist, but never run. */
  neverRuns = false;

  constructor(
    readonly kind: ProviderKind,
    readonly firewallFirst: boolean,
  ) {}

  testToken = () => Promise.resolve();
  regions = () => Promise.resolve([]);
  sizes = () => Promise.resolve([]);

  createFirewall(token: string, name: string, machineId: string | null) {
    expect(token).toBe(TOKEN);
    this.calls.push(`firewall ${name} for ${machineId}`);
    return Promise.resolve('fw-1');
  }

  createMachine(token: string, machine: NewMachine) {
    expect(token).toBe(TOKEN);
    this.calls.push(`machine ${machine.name} behind ${machine.firewallId}`);
    if (this.refuseMachine)
      return Promise.reject(new ProviderError(this.refuseMachine));
    this.userData.push(machine.userData);
    const id = String(60000000 + this.calls.length);
    this.machines.set(id, 0);
    return Promise.resolve(id);
  }

  /** Starting at the first read, running with its address from the second. */
  machine(_token: string, id: string): Promise<MachineState | null> {
    const reads = this.machines.get(id);
    if (reads === undefined) return Promise.resolve(null);
    this.machines.set(id, reads + 1);
    const running = reads > 0 && !this.neverRuns;
    return Promise.resolve({ running, ipv4: running ? IP : null });
  }

  deleteMachine = () => Promise.resolve();
  deleteFirewall = () => Promise.resolve();
}

describe('server create job', () => {
  let moduleRef: TestingModule;
  let db: DataSource;
  let queue: Queue;
  let teamId: string;
  let secrets: SecretBox;
  const providers: Record<ProviderKind, StandIn> = {
    hetzner: new StandIn('hetzner', true),
    digitalocean: new StandIn('digitalocean', false),
  };
  /** Whether SSH answers, and what each try was given. */
  const ssh = {
    answers: true,
    targets: [] as { host: string; user: string; hostKey: string }[],
    run(target: { host: string; user: string; hostKey: string }) {
      ssh.targets.push(target);
      return Promise.resolve(
        ssh.answers
          ? { exitCode: 0, stdout: '', stderr: '' }
          : {
              exitCode: 255,
              stdout: '',
              stderr: `ssh: connect to host ${IP} port 22: Connection refused\n`,
            },
      );
    },
  };
  let hostPrivateKey: string;

  /** A server as POST …/servers/create stores it, and its queued run. */
  const addServer = async (
    provider: ProviderKind,
    overrides: Partial<Server> = {},
  ) => {
    const tools = new SshTools();
    const login = await tools.generateKeyPair();
    const host = await tools.generateKeyPair();
    hostPrivateKey = host.privateKey;
    const server = await db.getRepository(Server).save({
      teamId,
      name: 'web-1',
      host: '',
      port: 22,
      sshUser: 'root',
      privateKey: secrets.encrypt(login.privateKey),
      publicKey: login.publicKey,
      hostKey: host.publicKey.split(' ').slice(0, 2).join(' '),
      hostPrivateKey: secrets.encrypt(host.privateKey),
      status: 'creating',
      provider,
      region: 'fsn1',
      size: 'cpx22',
      ...overrides,
    } as Partial<Server>);
    return { server, run: await addRun(server.id) };
  };
  const addRun = (serverId: string) =>
    db
      .getRepository(Run)
      .save({ serverId, playbook: 'server_create', status: 'queued' });
  const reload = async (serverId: string, runId: string) => ({
    server: await db.getRepository(Server).findOneByOrFail({ id: serverId }),
    run: await db.getRepository(Run).findOneByOrFail({ id: runId }),
  });
  const create = (serverId: string, runId: string) =>
    moduleRef.get(ServerCreate).run({ serverId, runId });

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRootAsync({
          useFactory: () => databaseOptions(loadConfig().databaseUrl),
        }),
        EngineWorkersModule,
      ],
    })
      .overrideProvider(CloudProviders)
      .useValue({ get: (kind: ProviderKind) => providers[kind] })
      .overrideProvider(SshExec)
      .useValue(ssh)
      .compile();
    db = moduleRef.get(DataSource);
    await resetDatabase(db);
    queue = moduleRef.get<Queue>(getQueueToken(ENGINE_QUEUE));
    await queue.obliterate({ force: true });
    secrets = moduleRef.get(SecretBox);
    moduleRef.get(ServerCreate).timing = {
      pollMs: 10,
      runningMs: 1000,
      sshMs: 100,
    };
    teamId = (await db.getRepository(Team).save({ name: 'Ops' })).id;
    for (const kind of ['hetzner', 'digitalocean'])
      await db.query(
        `INSERT INTO team_integrations (team_id, kind, token, tested_at) VALUES ($1, $2, $3, now())`,
        [teamId, kind, secrets.encrypt(TOKEN)],
      );
  });

  beforeEach(async () => {
    await db.query('DELETE FROM servers');
    for (const provider of Object.values(providers)) {
      provider.calls.length = 0;
      provider.userData.length = 0;
      provider.machines.clear();
      provider.refuseMachine = null;
      provider.neverRuns = false;
    }
    ssh.answers = true;
    ssh.targets.length = 0;
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await moduleRef.close();
  });

  it('creates the firewall, then the machine behind it, waits for it and for SSH, and queues the bootstrap', async () => {
    const { server, run } = await addServer('hetzner');
    await create(server.id, run.id);

    const after = await reload(server.id, run.id);
    expect(after.run.status).toBe('success');
    expect(providers.hetzner.calls).toEqual([
      'firewall web-1 for null',
      'machine web-1 behind fw-1',
    ]);
    // Each id recorded, the address as the host, and the host key's private half no longer kept.
    expect(after.server).toMatchObject({
      providerFirewallId: 'fw-1',
      providerId: '60000002',
      host: IP,
      hostPrivateKey: null,
      status: 'bootstrapping',
    });
    // The cloud-config went to the provider only: the machine's host key, root's login key.
    const [userData] = providers.hetzner.userData;
    expect(userData).toContain('#cloud-config');
    expect(userData).toContain(hostPrivateKey.split('\n')[3]);
    expect(userData).toContain(server.publicKey);
    // SSH with the host key Zillsh made, as root, at the new address.
    expect(ssh.targets[0]).toMatchObject({
      host: IP,
      user: 'root',
      hostKey: server.hostKey,
    });

    expect(after.run.log).toContain(
      'Zillsh: creating server web-1 at Hetzner: cpx22 in fsn1, Ubuntu 24.04.',
    );
    expect(after.run.log).toContain(
      'Zillsh: Hetzner created the firewall fw-1.',
    );
    expect(after.run.log).toContain(
      'Zillsh: Hetzner created the machine 60000002.',
    );
    expect(after.run.log).toContain(`Zillsh: the machine runs, at ${IP}.`);
    expect(after.run.log).toContain('Zillsh: SSH answers as root.');
    expect(after.run.log).not.toContain('PRIVATE KEY');
    expect(after.run.log).not.toContain(hostPrivateKey.split('\n')[3]);
    expect(after.run.log).not.toContain(TOKEN);

    // The bootstrap, queued as POST …/bootstrap queues it.
    const [bootstrap] = await db.getRepository(Run).findBy({
      serverId: server.id,
      playbook: 'server_bootstrap',
    });
    expect(bootstrap.status).toBe('queued');
    const job = await queue.getJob(bootstrap.id);
    expect(job?.name).toBe(SERVER_BOOTSTRAP);
    expect(job?.data).toEqual({ serverId: server.id, runId: bootstrap.id });
    expect(
      await db.query(
        'SELECT kind FROM activities WHERE server_id = $1 ORDER BY id',
        [server.id],
      ),
    ).toEqual([{ kind: 'server.bootstrap_queued' }]);
  });

  it('creates the Droplet first, then its firewall for it, on DigitalOcean', async () => {
    const { server, run } = await addServer('digitalocean');
    await create(server.id, run.id);
    expect((await reload(server.id, run.id)).run.status).toBe('success');
    expect(providers.digitalocean.calls).toEqual([
      'machine web-1 behind null',
      'firewall web-1 for 60000001',
    ]);
  });

  it('goes on from where it stopped when retried, and never creates a second machine', async () => {
    ssh.answers = false;
    const { server, run } = await addServer('hetzner');
    await create(server.id, run.id);

    let after = await reload(server.id, run.id);
    expect(after.run.status).toBe('failed');
    expect(after.server.status).toBe('failed');
    expect(after.run.log).toContain(
      `Zillsh: waiting for SSH failed: SSH didn't answer with that host key within 1 second. Last: ssh: connect to host ${IP} port 22: Connection refused`,
    );
    expect(after.server.providerId).toBe('60000002');
    expect(
      await db.query(
        'SELECT kind, message FROM activities WHERE server_id = $1 ORDER BY id',
        [server.id],
      ),
    ).toEqual([
      {
        kind: 'server.create_failed',
        message: 'Creation of server web-1 at Hetzner failed',
      },
    ]);

    // Retry: a new run of the same job.
    ssh.answers = true;
    const retry = await addRun(server.id);
    await create(server.id, retry.id);
    after = await reload(server.id, retry.id);
    expect(after.run.status).toBe('success');
    expect(after.run.log).toContain(
      'Zillsh: the firewall fw-1 exists already.',
    );
    expect(after.run.log).toContain(
      'Zillsh: the machine 60000002 exists already.',
    );
    expect(providers.hetzner.calls).toEqual([
      'firewall web-1 for null',
      'machine web-1 behind fw-1',
    ]);
    expect(after.server.status).toBe('bootstrapping');
  });

  it('fails plainly when the recorded machine is gone, rather than creating another', async () => {
    const { server, run } = await addServer('hetzner', {
      providerFirewallId: 'fw-1',
      providerId: '60000099',
      hostPrivateKey: null,
    });
    await create(server.id, run.id);
    const after = await reload(server.id, run.id);
    expect(after.run.status).toBe('failed');
    expect(after.run.log).toContain(
      "Zillsh: waiting for the machine to run failed: Hetzner has no machine 60000099 any more. Zillsh doesn't create another: remove this server, and create a new one.",
    );
    expect(providers.hetzner.calls).toEqual([]);
    expect(after.server.status).toBe('failed');
  });

  it("fails the step with the provider's words, keeping what it recorded for a retry", async () => {
    providers.hetzner.refuseMachine =
      'Hetzner already has a server named web-1';
    const { server, run } = await addServer('hetzner');
    await create(server.id, run.id);
    const after = await reload(server.id, run.id);
    expect(after.run.status).toBe('failed');
    expect(after.run.log).toContain(
      'Zillsh: creating the machine failed: Hetzner already has a server named web-1',
    );
    expect(after.server).toMatchObject({
      providerFirewallId: 'fw-1',
      providerId: null,
      status: 'failed',
    });
    // Still there, for the retry that creates the machine.
    expect(after.server.hostPrivateKey).not.toBeNull();
  });

  it('fails when the machine never runs within the time allowed', async () => {
    const { server, run } = await addServer('hetzner', {
      providerFirewallId: 'fw-1',
      providerId: '60000050',
      hostPrivateKey: null,
    });
    providers.hetzner.machines.set('60000050', 0);
    providers.hetzner.neverRuns = true;
    await create(server.id, run.id);
    expect((await reload(server.id, run.id)).run.log).toContain(
      "Zillsh: waiting for the machine to run failed: it didn't run with a public IPv4 address within 1 second",
    );
  });
});
