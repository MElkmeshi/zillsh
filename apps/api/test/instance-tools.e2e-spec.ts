import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { ENGINE_QUEUE } from '../src/engine/engine.module.js';
import { SecretBox } from '../src/modules/secrets/secret-box.js';
import { createTestApp, resetDatabase, sessionCookie } from './app.js';
import { SETUP_TOKEN } from './test-env.js';

// T-089: Stop and Start, the removal's choices, the database details and the
// log's parameters. Workers are off (test-env.ts), so queued jobs stay queued.
const password = 'a long enough password';
const cursor =
  's=01a4cf9efcf54d1fa0dd934aec725335;i=ffb;b=25ce429ca4984731800bc7fab3b074db;m=5b57a69a1;t=6627711493f85;x=b00f1ca42bc21dd5';

describe('instance tools: Stop, Start, removal choices, database, log', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let queue: Queue;
  let owner: string;
  let admin: string;
  let developer: string;
  let outsider: string;
  let teamId: string;
  let otherTeamId: string;
  let serverId: string;

  const api = (path = '', team = teamId) => `/teams/${team}/instances${path}`;
  const post = (path: string, cookie = owner, team = teamId) =>
    request(ctx.http).post(api(path, team)).set('Cookie', cookie);
  const count = async (sql: string, params: unknown[] = []) =>
    ((await ctx.dataSource.query(sql, params))[0]?.n as number) ?? 0;
  const statusOf = async (id: string) =>
    (
      await ctx.dataSource.query('SELECT status FROM instances WHERE id = $1', [
        id,
      ])
    )[0]?.status as string;
  /** A new instance with a database, as a successful creation leaves it. */
  const instance = async (name: string, production = false) => {
    const id = (
      await request(ctx.http)
        .post(api())
        .set('Cookie', owner)
        .send({ name, serverId, odooVersion: '17.0', production })
        .expect(201)
    ).body.instance.id as string;
    await ctx.dataSource.query(
      `UPDATE runs SET status = 'success' WHERE id IN
         (SELECT run_id FROM updates WHERE instance_id = $1)`,
      [id],
    );
    await ctx.dataSource.query(
      `UPDATE instances SET status = 'running', current_update_id =
         (SELECT id FROM updates WHERE instance_id = $1 LIMIT 1) WHERE id = $1`,
      [id],
    );
    return id;
  };
  /** What the engine leaves after a run: it ended, and the status it set. */
  const ran = async (runId: string, id?: string, status?: string) => {
    await ctx.dataSource.query(
      `UPDATE runs SET status = 'success' WHERE id = $1`,
      [runId],
    );
    if (id && status)
      await ctx.dataSource.query(
        'UPDATE instances SET status = $2 WHERE id = $1',
        [id, status],
      );
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.dataSource);
    queue = ctx.app.get<Queue>(getQueueToken(ENGINE_QUEUE));
    await queue.obliterate({ force: true });
    owner = sessionCookie(
      await request(ctx.http).post('/setup').send({
        name: 'Owner',
        email: 'owner@example.test',
        password,
        token: SETUP_TOKEN,
      }),
    );
    const newTeam = async (name: string) =>
      (
        await request(ctx.http)
          .post('/teams')
          .set('Cookie', owner)
          .send({ name })
      ).body.id as string;
    teamId = await newTeam('Acme');
    otherTeamId = await newTeam('Other');
    const join = async (team: string, role: string, email: string) => {
      const { token } = (
        await request(ctx.http)
          .post(`/teams/${team}/invites`)
          .set('Cookie', owner)
          .send({ role })
      ).body;
      return sessionCookie(
        await request(ctx.http)
          .post(`/invites/${token}/accept`)
          .send({ name: email, email, password }),
      );
    };
    admin = await join(teamId, 'admin', 'admin@example.test');
    developer = await join(teamId, 'developer', 'dev@example.test');
    outsider = await join(otherTeamId, 'admin', 'outsider@example.test');
    serverId = (
      await request(ctx.http)
        .post(`/teams/${teamId}/servers`)
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'testserver', user: 'ubuntu' })
    ).body.id as string;
    await ctx.dataSource.query(
      `UPDATE servers SET status = 'ready', facts = '{"postgres_version": "16"}' WHERE id = $1`,
      [serverId],
    );
    await request(ctx.http)
      .patch(`/teams/${teamId}`)
      .set('Cookie', owner)
      .send({ baseDomain: 'zill.test' })
      .expect(200);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('stops and starts for owners and admins: 202, a run, ids only in the job', async () => {
    const shop = await instance('shop', true);
    await post(`/${shop}/stop`, developer).expect(403);
    await post(`/${shop}/start`, developer).expect(403);
    await post(`/${shop}/stop`, outsider).expect(404);
    await post(`/${shop}/stop`, outsider, otherTeamId).expect(404);
    await post('/zzzzzzzz/stop').expect(404);

    // Production included, for admins too, as Restart.
    const stop = await post(`/${shop}/stop`, admin).expect(202);
    expect(Object.keys(stop.body)).toEqual(['runId']);
    const job = await queue.getJob(stop.body.runId);
    expect(job?.name).toBe('instance.stop');
    expect(job?.data).toEqual({ instanceId: shop, runId: stop.body.runId });
    const [run] = await ctx.dataSource.query(
      `SELECT r.playbook, r.status, u.email, i.restart_run_id, i.status AS instance_status
       FROM runs r JOIN users u ON u.id = r.created_by JOIN instances i ON i.id = $2
       WHERE r.id = $1`,
      [stop.body.runId, shop],
    );
    expect(run).toEqual({
      playbook: 'instance_stop',
      status: 'queued',
      email: 'admin@example.test',
      restart_run_id: stop.body.runId,
      instance_status: 'running', // until the run ends
    });

    // While it is queued, the instance is busy.
    expect((await post(`/${shop}/start`).expect(409)).body.code).toBe('busy');
    expect((await post(`/${shop}/restart`).expect(409)).body.code).toBe('busy');

    await ran(stop.body.runId, shop, 'stopped');
    const again = await post(`/${shop}/stop`).expect(409);
    expect(again.body).toMatchObject({
      statusCode: 409,
      code: 'stopped',
      message: 'This instance is stopped already',
    });

    const start = await post(`/${shop}/start`).expect(202);
    const startJob = await queue.getJob(start.body.runId);
    expect(startJob?.name).toBe('instance.start');
    expect(startJob?.data).toEqual({
      instanceId: shop,
      runId: start.body.runId,
    });
    expect(
      (
        await ctx.dataSource.query('SELECT playbook FROM runs WHERE id = $1', [
          start.body.runId,
        ])
      )[0].playbook,
    ).toBe('instance_start');
    await ran(start.body.runId, shop, 'running');

    // No database yet: nothing to stop or start.
    await ctx.dataSource.query(
      'UPDATE instances SET current_update_id = NULL WHERE id = $1',
      [shop],
    );
    expect((await post(`/${shop}/stop`).expect(409)).body.code).toBe(
      'no_database',
    );
    expect((await post(`/${shop}/start`).expect(409)).body.code).toBe(
      'no_database',
    );
  });

  it('answers 409 stopped, "Start the instance first", to what would start a stopped instance', async () => {
    const shop = await instance('stopped-shop');
    const other = await instance('source');
    await ctx.dataSource.query(
      `UPDATE instances SET status = 'stopped' WHERE id = $1`,
      [shop],
    );
    const stopped = (res: request.Response) => {
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        statusCode: 409,
        code: 'stopped',
        message: 'Start the instance first',
      });
    };
    stopped(await post(`/${shop}/updates`).send({}));
    stopped(await post(`/${shop}/copy`).send({ fromInstanceId: other }));
    stopped(await post(`/${shop}/restart`));
    stopped(
      await request(ctx.http)
        .patch(api(`/${shop}`))
        .set('Cookie', owner)
        .send({ production: true }),
    );
    const conf = (
      await request(ctx.http)
        .get(api(`/${shop}/settings/odoo-conf`))
        .set('Cookie', owner)
        .expect(200)
    ).body as { versionId: string | null };
    stopped(
      await request(ctx.http)
        .put(api(`/${shop}/settings/odoo-conf`))
        .set('Cookie', owner)
        .send({ text: 'workers = 2\n', basedOn: conf.versionId }),
    );
    // The shell first needs a trusted host key (else 409 without a code).
    await ctx.dataSource.query(
      `UPDATE servers SET host_key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIT089' WHERE id = $1`,
      [serverId],
    );
    stopped(await post(`/${shop}/shell`).send({}));
    await ctx.dataSource.query(
      'UPDATE servers SET host_key = NULL WHERE id = $1',
      [serverId],
    );
    // Nothing was stored.
    expect(
      await count(
        `SELECT count(*)::int AS n FROM updates WHERE instance_id = $1`,
        [shop],
      ),
    ).toBe(1);
  });

  it('skips a push to a stopped instance, keeps its commit, and says so in Activity', async () => {
    const shop = await instance('pushed');
    const repository = (
      await post(`/${shop}/repositories`)
        .send({ url: 'git@github.com:acme/addons.git' })
        .expect(201)
    ).body as { id: string; webhookSecret: string };
    await ctx.dataSource.query(
      `UPDATE instances SET status = 'stopped' WHERE id = $1`,
      [shop],
    );
    const commit = 'c'.repeat(40);
    const raw = JSON.stringify({ ref: 'refs/heads/main', after: commit });
    const res = await request(ctx.http)
      .post(`/webhooks/repositories/${repository.id}`)
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', 'push')
      .set(
        'X-Hub-Signature-256',
        `sha256=${createHmac('sha256', repository.webhookSecret).update(raw).digest('hex')}`,
      )
      .send(raw)
      .expect(200);
    expect(res.body).toEqual({ updateId: null });
    const [row] = await ctx.dataSource.query(
      'SELECT target FROM repositories WHERE id = $1',
      [repository.id],
    );
    expect(row.target).toBe(commit);
    const [activity] = await ctx.dataSource.query(
      `SELECT kind, message, actor_id FROM activities WHERE instance_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [shop],
    );
    expect(activity).toEqual({
      kind: 'update.skipped',
      message: 'Push to acme/addons (ccccccc) skipped: pushed is stopped',
      actor_id: null,
    });
    expect(
      await count(
        `SELECT count(*)::int AS n FROM updates WHERE instance_id = $1`,
        [shop],
      ),
    ).toBe(1);
  });

  it('backs up a stopped instance', async () => {
    const shop = await instance('cold');
    await ctx.dataSource.query(
      `INSERT INTO backup_storages (team_id, endpoint, region, bucket, prefix, access_key, secret_key)
       VALUES ($1, 'http://s3:7070', 'us-east-1', 'zill-backups', 't089', 'zill-dev', $2)
       ON CONFLICT (team_id) DO NOTHING`,
      [teamId, ctx.app.get(SecretBox).encrypt('zill-dev-secret-key')],
    );
    await ctx.dataSource.query(
      `UPDATE instances SET status = 'stopped' WHERE id = $1`,
      [shop],
    );
    await post(`/${shop}/backups`).expect(202);
  });

  it('checks the removal choices before anything is stored', async () => {
    const shop = await instance('removed', true);
    const remove = (body: object, cookie = owner, id = shop) =>
      request(ctx.http)
        .delete(api(`/${id}`))
        .set('Cookie', cookie)
        .send(body);
    const runs = () => count('SELECT count(*)::int AS n FROM runs');
    const before = await runs();

    await remove({ finalBackup: true }, admin).expect(403); // production: owners only
    await remove({ finalBackup: true }).expect(400); // confirmName first
    const confirmName = 'removed';
    await remove({ confirmName, keepDatabase: 'yes' }).expect(400);
    await remove({ confirmName, keepEverything: true }).expect(400);
    const both = await remove({
      confirmName,
      finalBackup: true,
      deleteBackups: true,
    }).expect(400);
    expect(both.body.message).toMatch(/can't go together/);

    // Without the team's backup storage, no final backup.
    await ctx.dataSource.query(
      'DELETE FROM backup_storages WHERE team_id = $1',
      [teamId],
    );
    const noStorage = await remove({ confirmName, finalBackup: true }).expect(
      400,
    );
    expect(noStorage.body.message).toMatch(/backup storage/);
    await ctx.dataSource.query(
      `INSERT INTO backup_storages (team_id, endpoint, region, bucket, prefix, access_key, secret_key)
       VALUES ($1, 'http://s3:7070', 'us-east-1', 'zill-backups', 't089', 'zill-dev', $2)`,
      [teamId, ctx.app.get(SecretBox).encrypt('zill-dev-secret-key')],
    );
    // Without a database, nothing to back up.
    const [{ current_update_id: current }] = await ctx.dataSource.query(
      'SELECT current_update_id FROM instances WHERE id = $1',
      [shop],
    );
    await ctx.dataSource.query(
      'UPDATE instances SET current_update_id = NULL WHERE id = $1',
      [shop],
    );
    expect(
      (await remove({ confirmName, finalBackup: true }).expect(409)).body.code,
    ).toBe('no_database');
    await ctx.dataSource.query(
      'UPDATE instances SET current_update_id = $2 WHERE id = $1',
      [shop, current],
    );
    expect(await runs()).toBe(before);
    expect(await statusOf(shop)).toBe('running');

    // Allowed: the final backup is stored queued, with its own run and no job.
    await ctx.dataSource.query(
      `UPDATE instances SET status = 'stopped' WHERE id = $1`,
      [shop],
    );
    const res = await remove({
      confirmName,
      keepDatabase: true,
      keepFilestore: true,
      finalBackup: true,
    }).expect(202);
    expect(Object.keys(res.body).sort()).toEqual(['backupId', 'runId']);
    const job = await queue.getJob(res.body.runId);
    expect(job?.name).toBe('instance.remove');
    expect(job?.data).toEqual({
      instanceId: shop,
      runId: res.body.runId,
      keepDatabase: true,
      keepFilestore: true,
      finalBackupId: res.body.backupId,
      statusBefore: 'stopped',
    });
    const [backup] = await ctx.dataSource.query(
      `SELECT b.kind, b.status, b.instance_id, r.playbook, r.status AS run_status
       FROM backups b JOIN runs r ON r.id = b.run_id WHERE b.id = $1`,
      [res.body.backupId],
    );
    expect(backup).toEqual({
      kind: 'manual',
      status: 'queued',
      instance_id: shop,
      playbook: 'instance_backup',
      run_status: 'queued',
    });
    expect(await statusOf(shop)).toBe('removing');
    const [queued] = await ctx.dataSource.query(
      `SELECT message FROM activities WHERE instance_id = $1 AND kind = 'backup.queued'`,
      [shop],
    );
    expect(queued.message).toBe(
      'Final backup of removed queued, before its removal',
    );

    // Without choices, the job is what it always was.
    const plain = await instance('plain');
    const removed = await remove({}, admin, plain).expect(202);
    expect(removed.body.backupId).toBeNull();
    expect((await queue.getJob(removed.body.runId))?.data).toEqual({
      instanceId: plain,
      runId: removed.body.runId,
    });
    // deleteBackups alone needs nothing.
    const third = await instance('third');
    const deleting = await remove({ deleteBackups: true }, admin, third).expect(
      202,
    );
    expect((await queue.getJob(deleting.body.runId))?.data).toEqual({
      instanceId: third,
      runId: deleting.body.runId,
      deleteBackups: true,
    });
  });

  it('shows the database details and the last 30 days of sizes, to every role', async () => {
    const shop = await instance('sized');
    await ctx.dataSource.query(
      `INSERT INTO instance_sizes (instance_id, day, database_bytes, filestore_bytes, read_at)
       SELECT $1, (now() AT TIME ZONE 'UTC')::date - d, 1000 + d, 2000 + d, now()
       FROM generate_series(0, 40) AS d`,
      [shop],
    );
    const res = await request(ctx.http)
      .get(api(`/${shop}/database`))
      .set('Cookie', developer)
      .expect(200);
    const name = `zill_${shop}`;
    expect(res.body).toMatchObject({
      name,
      role: name,
      postgresVersion: '16',
      host: 'local socket',
      port: 5432,
      connectCommand: `sudo -u ${name} psql ${name}`,
    });
    const sizes = res.body.sizes as {
      day: string;
      databaseBytes: number;
      filestoreBytes: number;
    }[];
    expect(sizes).toHaveLength(30);
    expect(sizes.at(-1)).toEqual({
      day: new Date().toISOString().slice(0, 10),
      databaseBytes: 1000,
      filestoreBytes: 2000,
    });
    expect(sizes[0].databaseBytes).toBe(1029); // oldest first
    await request(ctx.http)
      .get(api(`/${shop}/database`))
      .set('Cookie', outsider)
      .expect(404);
    await request(ctx.http)
      .get(api(`/${shop}/database`, otherTeamId))
      .set('Cookie', outsider)
      .expect(404);
    await request(ctx.http)
      .get(api('/zzzzzzzz/database'))
      .set('Cookie', owner)
      .expect(404);
    // The readings go with the instance.
    await ctx.dataSource.query('DELETE FROM instances WHERE id = $1', [shop]);
    expect(
      await count(
        'SELECT count(*)::int AS n FROM instance_sizes WHERE instance_id = $1',
        [shop],
      ),
    ).toBe(0);
  });

  it("checks the log's parameters before reaching the server", async () => {
    const shop = await instance('logged');
    const log = (query: string, cookie = developer) =>
      request(ctx.http)
        .get(api(`/${shop}/log${query}`))
        .set('Cookie', cookie);
    for (const query of [
      '?lines=0',
      '?lines=2001',
      '?lines=abc',
      `?before=${encodeURIComponent('s=1;i=2')}`,
      `?before=${encodeURIComponent(`${cursor};x=1`)}`,
      `?before=${encodeURIComponent(`${cursor}\n`)}`,
      '?grep=',
      `?grep=${'a'.repeat(201)}`,
      `?grep=${encodeURIComponent('a\nb')}`,
      '?tail=1',
    ])
      await log(query).expect(400);
    for (const query of ['', '?range=30d', '?range=1h&lines=2'])
      await request(ctx.http)
        .get(api(`/${shop}/log/download${query}`))
        .set('Cookie', developer)
        .expect(400);
    // Valid ones pass validation, then the server's trusted key is checked:
    // this one has none, so 409 (the deploy spec reads a real log).
    await log(
      `?lines=10&before=${encodeURIComponent(cursor)}&grep=${'a'.repeat(200)}`,
    ).expect(409);
    await request(ctx.http)
      .get(api(`/${shop}/log/download?range=7d`))
      .set('Cookie', developer)
      .expect(409);
    await request(ctx.http)
      .get(api(`/${shop}/log?lines=10`, otherTeamId))
      .set('Cookie', outsider)
      .expect(404);
    await request(ctx.http)
      .get(api(`/${shop}/log/download?range=1h`))
      .set('Cookie', outsider)
      .expect(404);
  });
});
