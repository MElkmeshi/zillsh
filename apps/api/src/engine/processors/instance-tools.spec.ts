import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { lookup } from 'node:dns/promises';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import {
  createTestApp,
  resetDatabase,
  sessionCookie,
} from '../../../test/app.js';
import { SETUP_TOKEN } from '../../../test/test-env.js';
import {
  fixture,
  testServer as target,
  viaNginx,
} from '../../../test/testserver.js';
import { loadConfig } from '../../config/config.js';
import { databaseOptions } from '../../config/database.js';
import { SecretBox } from '../../modules/secrets/secret-box.js';
import { ENGINE_QUEUE } from '../engine.module.js';
import { SizesCollector } from '../metrics/sizes-collector.js';
import { SERVER_BOOTSTRAP } from '../jobs.js';
import { SshExec } from '../ssh/ssh-exec.js';
import { EngineWorkersModule } from './engine-workers.module.js';

// T-089 on the compose test server, with the dev S3 store for the final backup:
//   docker compose -f compose.dev.yml up -d --wait testserver s3
// Deploys T-018's fixture, stops it (503 through Nginx) and starts it, reads
// its database details with a size reading, its older log lines, a search
// and a download, then removes it keeping its database and filestore after a
// final backup.
const MINUTE = 60_000;
const env = process.env as Record<string, string>;
const storage = {
  endpoint: env.ZILL_DEV_S3_ENDPOINT,
  region: env.ZILL_DEV_S3_REGION,
  bucket: env.ZILL_DEV_S3_BUCKET,
  accessKey: env.ZILL_DEV_S3_ACCESS_KEY,
  secretKey: env.ZILL_DEV_S3_SECRET_KEY,
};
const password = 'a long enough password';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('instance tools on a server', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let workers: INestApplicationContext;
  let db: DataSource;
  let queue: Queue;
  let owner: string;
  let teamId: string;
  let serverId: string;
  let prefix: string;

  const team = (path: string) => `/teams/${teamId}${path}`;
  const settled = async (runId: string, minutes: number) => {
    const deadline = performance.now() + minutes * MINUTE;
    for (;;) {
      const [row] = await db.query(
        'SELECT status, log FROM runs WHERE id = $1',
        [runId],
      );
      if (
        !['queued', 'running'].includes(row.status) ||
        performance.now() > deadline
      )
        return row as { status: string; log: string };
      await sleep(1000);
    }
  };
  const onServer = async (script: string) => {
    const result = await new SshExec().run(target, ['sh', '-c', script], {
      timeoutMs: 60_000,
    });
    if (result.exitCode !== 0) throw new Error(`${script}\n${result.stderr}`);
    return result.stdout.trim();
  };
  const statusOf = async (id: string) =>
    (await db.query('SELECT status FROM instances WHERE id = $1', [id]))[0]
      ?.status as string | undefined;
  const activity = async (id: string, kind: string) =>
    (
      await db.query(
        `SELECT message FROM activities WHERE instance_id = $1 AND kind = $2
         ORDER BY id DESC LIMIT 1`,
        [id, kind],
      )
    )[0]?.message as string | undefined;

  beforeAll(async () => {
    await lookup('testserver').catch(() => {
      throw new Error(
        'The test server is not running: docker compose -f compose.dev.yml up -d --wait testserver s3',
      );
    });
    ctx = await createTestApp();
    db = ctx.dataSource;
    queue = ctx.app.get<Queue>(getQueueToken(ENGINE_QUEUE));
    await resetDatabase(db);
    await queue.obliterate({ force: true });
    workers = await (
      await Test.createTestingModule({
        imports: [
          TypeOrmModule.forRootAsync({
            useFactory: () => databaseOptions(loadConfig().databaseUrl),
          }),
          EngineWorkersModule,
        ],
      }).compile()
    ).init();

    owner = sessionCookie(
      await request(ctx.http).post('/setup').send({
        name: 'Owner',
        email: 'owner@example.test',
        password,
        token: SETUP_TOKEN,
      }),
    );
    teamId = (
      await request(ctx.http)
        .post('/teams')
        .set('Cookie', owner)
        .send({ name: 'Ops' })
    ).body.id;
    await request(ctx.http)
      .patch(team(''))
      .set('Cookie', owner)
      .send({ baseDomain: 'zill.test' })
      .expect(200);
    prefix = `t089-${Date.now()}`;
    await request(ctx.http)
      .post(team('/backup-storages'))
      .set('Cookie', owner)
      .send({ name: 'Backups', kind: 's3', s3: { ...storage, prefix } })
      .expect(201);
    serverId = (
      await request(ctx.http)
        .post(team('/servers'))
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'testserver', user: 'ubuntu' })
    ).body.id;
    await db.query(
      `UPDATE servers SET private_key = $2, host_key = $3, status = 'ready' WHERE id = $1`,
      [
        serverId,
        workers.get(SecretBox).encrypt(target.privateKey),
        target.hostKey,
      ],
    );
  }, 2 * MINUTE);

  afterAll(async () => {
    await workers?.close();
    await ctx?.app.close();
  });

  it(
    'stops and starts, reads its database and log, and removes it keeping what was asked',
    async () => {
      const times: Record<string, number> = {};
      const timed = async <T>(name: string, step: () => Promise<T>) => {
        const start = performance.now();
        try {
          return await step();
        } finally {
          times[name] = Math.round((performance.now() - start) / 1000);
        }
      };

      // Bootstrap (quick when already done), then the fixture, deployed for real.
      const [{ id: boot }] = await db.query(
        `INSERT INTO runs (server_id, playbook, status) VALUES ($1, 'server_bootstrap', 'queued') RETURNING id`,
        [serverId],
      );
      await queue.add(
        SERVER_BOOTSTRAP,
        { serverId, runId: boot },
        { jobId: boot },
      );
      const booted = await timed('bootstrap', () => settled(boot, 20));
      expect(booted.status, booted.log.slice(-3000)).toBe('success');
      await onServer("sudo -n systemctl stop 'zill-odoo@*' 2>/dev/null; true");
      fixture('publish');
      await queue.pause();
      const created = (
        await request(ctx.http)
          .post(team('/instances'))
          .set('Cookie', owner)
          .send({
            name: 'shop',
            odooVersion: '17.0',
            serverId,
            production: true,
          })
          .expect(201)
      ).body as {
        instance: { id: string; hostname: string };
        update: { runId: string };
      };
      const { id, hostname } = created.instance;
      const { deployKey } = (
        await request(ctx.http)
          .post(team(`/instances/${id}/repositories`))
          .set('Cookie', owner)
          .send({ url: 'git@testserver:/srv/git/sample_addons.git' })
          .expect(201)
      ).body as { deployKey: string };
      fixture('authorize', deployKey);
      await queue.resume();
      const deployed = await timed('deploy', () =>
        settled(created.update.runId, 20),
      );
      expect(deployed.status, deployed.log.slice(-3000)).toBe('success');
      expect((await viaNginx(hostname)).status).toBe(200);

      // Stop: Zillsh's 503 page through Nginx, the unit disabled.
      const stop = (
        await request(ctx.http)
          .post(team(`/instances/${id}/stop`))
          .set('Cookie', owner)
          .expect(202)
      ).body as { runId: string };
      const stopped = await timed('stop', () => settled(stop.runId, 5));
      expect(stopped.status, stopped.log.slice(-3000)).toBe('success');
      expect(await statusOf(id)).toBe('stopped');
      expect((await viaNginx(hostname)).status).toBe(503);
      expect(
        await onServer(
          // As root: the management user has no bus of its own on the test server.
          `sudo -n systemctl is-enabled zill-odoo@${id}.service 2>/dev/null; true`,
        ),
      ).toBe('disabled');
      expect(await activity(id, 'instance.stopped')).toBe(
        'Stop of shop succeeded',
      );
      // While stopped: no update, but a backup.
      const refused = await request(ctx.http)
        .post(team(`/instances/${id}/updates`))
        .set('Cookie', owner)
        .send({})
        .expect(409);
      expect(refused.body.code).toBe('stopped');

      // Start: Odoo answers again.
      const start = (
        await request(ctx.http)
          .post(team(`/instances/${id}/start`))
          .set('Cookie', owner)
          .expect(202)
      ).body as { runId: string };
      const started = await timed('start', () => settled(start.runId, 5));
      expect(started.status, started.log.slice(-3000)).toBe('success');
      expect(await statusOf(id)).toBe('running');
      expect((await viaNginx(hostname)).status).toBe(200);
      expect(await activity(id, 'instance.started')).toBe(
        'Start of shop succeeded',
      );

      // The database details, with today's reading.
      await timed('sizes', () => workers.get(SizesCollector).collectAll());
      const database = (
        await request(ctx.http)
          .get(team(`/instances/${id}/database`))
          .set('Cookie', owner)
          .expect(200)
      ).body as {
        name: string;
        postgresVersion: string;
        sizes: { day: string; databaseBytes: number; filestoreBytes: number }[];
      };
      expect(database).toMatchObject({
        name: `zill_${id}`,
        postgresVersion: '16',
        connectCommand: `sudo -u zill_${id} psql zill_${id}`,
      });
      expect(database.sizes).toHaveLength(1);
      expect(database.sizes[0].day).toBe(new Date().toISOString().slice(0, 10));
      expect(database.sizes[0].databaseBytes).toBeGreaterThan(1_000_000);
      expect(database.sizes[0].filestoreBytes).toBeGreaterThan(0);

      // The log: the newest lines, the ones before them, a search, a download.
      const log = (query: string) =>
        request(ctx.http)
          .get(team(`/instances/${id}/log${query}`))
          .set('Cookie', owner);
      const newest = (await log('?lines=5').expect(200)).body as {
        lines: string[];
        cursor: string | null;
      };
      expect(newest.lines).toHaveLength(5);
      expect(newest.cursor).toMatch(/^s=[0-9a-f]{32};/);
      const older = (
        await log(
          `?lines=5&before=${encodeURIComponent(newest.cursor!)}`,
        ).expect(200)
      ).body as { lines: string[]; cursor: string | null };
      expect(older.lines.length).toBeGreaterThan(0);
      // By their timestamps: the page before ends no later than this one starts.
      expect(
        older.lines.at(-1)!.slice(0, 25) <= newest.lines[0].slice(0, 25),
      ).toBe(true);
      expect(older.cursor).not.toBe(newest.cursor);
      // Odoo logs every request: the ones viaNginx made.
      const found = (
        await log(`?grep=${encodeURIComponent('GET /web/login')}`).expect(200)
      ).body as { lines: string[] };
      expect(found.lines.length).toBeGreaterThan(0);
      expect(found.lines.every((l) => l.includes('GET /web/login'))).toBe(true);
      expect(
        (await log('?grep=zzz-no-such-line-zzz').expect(200)).body,
      ).toEqual({ lines: [], cursor: null });
      expect((await log('?grep=(').expect(400)).body.message).toMatch(
        /not a valid regular expression/,
      );
      const download = await timed('download', () =>
        request(ctx.http)
          .get(team(`/instances/${id}/log/download?range=1h`))
          .set('Cookie', owner)
          .buffer(true)
          .parse((res, done) => {
            let text = '';
            res.on('data', (chunk: Buffer) => (text += chunk.toString()));
            res.on('end', () => done(null, text));
          })
          .expect(200),
      );
      expect(download.headers['content-type']).toBe(
        'text/plain; charset=utf-8',
      );
      expect(download.headers['content-disposition']).toBe(
        'attachment; filename="shop-1h.log"',
      );
      expect(download.body as string).toContain('GET /web/login');
      expect(download.body as string).not.toContain('-- Zillsh:');

      // Removal: a final backup first, the database and filestore kept.
      const removal = (
        await request(ctx.http)
          .delete(team(`/instances/${id}`))
          .set('Cookie', owner)
          .send({
            confirmName: 'shop',
            keepDatabase: true,
            keepFilestore: true,
            finalBackup: true,
          })
          .expect(202)
      ).body as { runId: string; backupId: string };
      const removed = await timed('removal', () => settled(removal.runId, 15));
      expect(removed.status, removed.log.slice(-3000)).toBe('success');
      const [backup] = await db.query(
        'SELECT status, key, instance_id FROM backups WHERE id = $1',
        [removal.backupId],
      );
      expect(backup.status).toBe('success');
      const s3 = new S3Client({
        endpoint: storage.endpoint,
        region: storage.region,
        forcePathStyle: true,
        credentials: {
          accessKeyId: storage.accessKey,
          secretAccessKey: storage.secretKey,
        },
      });
      const stored = (
        await s3.send(
          new ListObjectsV2Command({
            Bucket: storage.bucket,
            Prefix: `${backup.key}/`,
          }),
        )
      ).Contents?.map((o) => o.Key);
      expect(stored?.sort()).toEqual([
        `${backup.key}/database.dump`,
        `${backup.key}/filestore.tar.gz`,
      ]);
      s3.destroy();

      // Its record is gone; the kept parts are on the server, named in Activity.
      await vi.waitFor(async () => expect(await statusOf(id)).toBeUndefined(), {
        timeout: 10_000,
        interval: 200,
      });
      const keptDatabase = await onServer(
        `sudo -n -u postgres psql -tAc "SELECT datname FROM pg_database WHERE datname LIKE 'zill_${id}_removed_%'"`,
      );
      expect(keptDatabase).toMatch(new RegExp(`^zill_${id}_removed_\\d{8}$`));
      const keptFilestore = await onServer(
        `sudo -n sh -c 'ls -d /opt/zill/removed/${id}-*/filestore/zill_${id}'`,
      );
      expect(keptFilestore).toMatch(
        new RegExp(`^/opt/zill/removed/${id}-\\d{8}/filestore/zill_${id}$`),
      );
      const [message] = await db.query(
        `SELECT message FROM activities WHERE kind = 'instance.removed' ORDER BY id DESC LIMIT 1`,
      );
      expect(message.message).toBe(
        `shop removed; database kept as ${keptDatabase}, owned by postgres; filestore kept in ${keptFilestore.replace(/\/zill_[a-z0-9]+$/, '')}, owned by root`,
      );
      expect(removed.log).toContain(`kept as ${keptDatabase}`);

      // Leave the test server as it was.
      await onServer(
        `sudo -n -u postgres dropdb ${keptDatabase} && sudo -n rm -rf /opt/zill/removed/${id}-*`,
      );
      console.log(`T-089 deploy spec times (s): ${JSON.stringify(times)}`);
    },
    60 * MINUTE,
  );
});
