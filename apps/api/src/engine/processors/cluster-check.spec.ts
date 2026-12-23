import { Exec, KubeConfig } from '@kubernetes/client-node';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { existsSync, readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { DataSource } from 'typeorm';
import { resetDatabase } from '../../../test/app.js';
import { type ClusterConfig, loadConfig } from '../../config/config.js';
import { databaseOptions } from '../../config/database.js';
import { Run, Server } from '../../modules/servers/entities.js';
import { Team } from '../../modules/teams/entities.js';
import { TIMING } from '../cluster/checks.js';
import { ClusterClient } from '../cluster/cluster-client.js';
import { MANAGED } from '../cluster/pods.js';
import { ClusterCheck } from './cluster-check.js';
import { EngineWorkersModule } from './engine-workers.module.js';

// The cluster.check job on the cluster service, with the chart's own rights:
//   docker compose -f compose.dev.yml up -d --wait cluster
// Skipped without it.
const config = loadConfig().cluster as ClusterConfig;
const kubeconfig = config.kubeconfig ?? '';
const reachable =
  existsSync(kubeconfig) &&
  (await new ClusterClient(config)
    .connect()
    .version()
    .then(
      () => true,
      () => false,
    ));

describe.runIf(reachable)('cluster check job, on the cluster service', () => {
  let moduleRef: TestingModule;
  let db: DataSource;
  let teamId: string;
  let serverId: string;
  // What the next check is told of the cluster.
  let given: ClusterConfig;
  const cluster = () => new ClusterClient(config).connect();

  /** A check as POST …/bootstrap queues it, run to its end. */
  const check = async () => {
    const { id } = await db
      .getRepository(Run)
      .save({ serverId, playbook: 'cluster_check', status: 'queued' });
    const runId = id;
    const job = moduleRef.get(ClusterCheck).run({ serverId, runId });
    return {
      runId,
      done: job.then(async () => ({
        run: await db.getRepository(Run).findOneByOrFail({ id: runId }),
        server: await db.getRepository(Server).findOneByOrFail({
          id: serverId,
        }),
      })),
    };
  };
  /** Every object of a kind the checks make, by the label on all of Zillsh's. */
  const left = async () => {
    const [[label, value]] = Object.entries(MANAGED);
    const kinds = [
      ['batch/v1', 'Job'],
      ['v1', 'Pod'],
      ['v1', 'PersistentVolumeClaim'],
      ['networking.k8s.io/v1', 'Ingress'],
      ['postgresql.cnpg.io/v1', 'DatabaseRole'],
    ];
    const lists = await Promise.all(
      kinds.map(([apiVersion, kind]) =>
        cluster().list(apiVersion, kind, `${label}=${value}`),
      ),
    );
    return lists.flat().map((object) => object.metadata?.name);
  };
  /** As Postgres's administrator, in its pod. What psql printed. */
  const psql = async (statement: string) => {
    const kube = new KubeConfig();
    kube.loadFromFile(kubeconfig);
    let printed = '';
    const output = new Writable({
      write(chunk: Buffer, _encoding, done) {
        printed += chunk.toString();
        done();
      },
    });
    const [pod] = await cluster().pods(
      `cnpg.io/cluster=${config.postgres},cnpg.io/instanceRole=primary`,
    );
    await new Promise<void>((resolve, reject) => {
      new Exec(kube)
        .exec(
          config.namespace,
          pod.metadata!.name!,
          'postgres',
          ['psql', '-At', '-c', statement],
          output,
          output,
          null,
          false,
          ({ status }) =>
            status === 'Success' ? resolve() : reject(new Error(printed)),
        )
        .catch(reject);
    });
    return printed.trim();
  };

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRootAsync({
          useFactory: () => databaseOptions(loadConfig().databaseUrl),
        }),
        EngineWorkersModule,
      ],
    })
      .overrideProvider(ClusterClient)
      .useValue({ connect: () => new ClusterClient(given).connect() })
      .compile();
    db = moduleRef.get(DataSource);
    await resetDatabase(db);
    teamId = (await db.getRepository(Team).save({ name: 'Ops' })).id;
    serverId = (
      await db
        .getRepository(Server)
        .save({ teamId, name: 'K8s', kind: 'cluster' })
    ).id;
  });

  beforeEach(() => {
    given = config;
  });

  afterAll(async () => {
    await psql('GRANT CONNECT ON DATABASE postgres TO PUBLIC');
    await moduleRef.close();
  });

  it('finds everything, records it, and leaves nothing behind', async () => {
    // Left by a check that never ended.
    await cluster().create({
      apiVersion: 'v1',
      kind: 'PersistentVolumeClaim',
      metadata: {
        name: 'zillsh-check-left',
        labels: { ...MANAGED, 'zillsh/check': 'left' },
      },
      spec: {
        accessModes: ['ReadWriteMany'],
        storageClassName: config.storageClass,
        resources: { requests: { storage: '1Mi' } },
      },
    } as never);
    const { runId, done } = await check();
    // The role's password, while there is one.
    const secret = {
      apiVersion: 'v1',
      kind: 'Secret',
      name: `zillsh-check-${runId.slice(0, 8)}-role-password`,
    };
    let password = '';
    await vi.waitFor(
      async () => {
        const found = await cluster().get<{
          data?: Record<string, string>;
          metadata?: object;
        }>(secret);
        password = Buffer.from(
          found?.data?.password ?? '',
          'base64',
        ).toString();
        expect(password).not.toBe('');
      },
      { timeout: 90_000, interval: 500 },
    );
    const { run, server } = await done;
    console.log(run.log);

    expect(run.status).toBe('success');
    expect(run.log).not.toContain('fatal:');
    expect(run.log).toContain(
      'Deleting PersistentVolumeClaim zillsh-check-left',
    );
    expect(server.status).toBe('ready');
    expect(server.facts).toMatchObject({
      kubernetes_version: expect.stringMatching(/^1\.\d+/) as string,
      cloudnativepg_version: expect.stringMatching(/^1\.\d+/) as string,
      postgres_version: '18',
      lock: 'ok',
    });
    expect(await left()).toEqual([]);
    expect(await cluster().get(secret)).toBeNull();
    expect(
      await psql(
        "SELECT count(*) FROM pg_roles WHERE rolname LIKE 'zillsh-check%'",
      ),
    ).toBe('0');

    const token = /token: (\S+)/.exec(readFileSync(kubeconfig, 'utf8'))![1];
    const kept = JSON.stringify([run, server]);
    expect(kept).not.toContain(token);
    expect(kept).not.toContain(password);
    expect(kept).not.toContain(
      Buffer.from(password).toString('base64').replace(/=+$/, ''),
    );
  }, 240_000);

  it('names everything missing in one run, and cleans up', async () => {
    await psql('REVOKE CONNECT ON DATABASE postgres FROM PUBLIC');
    given = { ...config, storageClass: 'no-such-class' };
    const { run, server } = await (await check()).done;
    console.log(run.log);

    expect(run.status).toBe('failed');
    expect(server.status).toBe('failed');
    expect(server.facts).not.toBeNull(); // the last good check's
    const last = run.log.trim().split('\n').at(-1);
    expect(last).toMatch(/^Zillsh: 2 things to put right/);
    expect(last).toContain('GRANT CONNECT ON DATABASE postgres TO PUBLIC');
    expect(last).toContain('There is no storage class no-such-class');
    expect(await left()).toEqual([]);
    const [alert] = (await db.query(
      `SELECT message FROM notifications WHERE kind = 'bootstrap_failed'`,
    )) as { message: string }[];
    expect(alert.message).toBe('Check of cluster K8s failed');
  }, 240_000);

  it('blames an image that cannot be pulled once, and still checks the rest', async () => {
    await psql('GRANT CONNECT ON DATABASE postgres TO PUBLIC');
    given = {
      ...config,
      runtimeImage: 'mirror/no-such-image:0',
      ingressClass: 'no-such-class',
    };
    moduleRef.get(ClusterCheck).timing = { ...TIMING, ingressMs: 5000 };
    const { run } = await (await check()).done;
    console.log(run.log);

    expect(run.status).toBe('failed');
    expect(run.log.trim().split('\n').at(-1)).toMatch(
      /^Zillsh: 1 thing to put right, then check again: The image mirror\/no-such-image:0 can't be used/,
    );
    expect(run.log).toContain('[WARNING]: The Ingress class no-such-class');
    expect(await left()).toEqual([]);
  }, 240_000);

  it('says that a cluster which is not there cannot be reached', async () => {
    given = { ...config, kubeconfig: '/nowhere/config' };
    const { run, server } = await (await check()).done;
    expect(run.status).toBe('failed');
    expect(server.status).toBe('failed');
    expect(run.log.trim()).toBe(
      "Zillsh: Kubernetes can't be reached: there is no file /nowhere/config (KUBECONFIG).",
    );
  });
});
