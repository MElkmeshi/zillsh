import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { ENGINE_QUEUE } from '../src/engine/engine.module.js';
import { INSTANCE_DOMAINS } from '../src/engine/jobs.js';
import { ActivityService } from '../src/modules/activity/activity.service.js';
import { CertificateProbe } from '../src/modules/instances/certificate-probe.js';
import { DnsResolver } from '../src/modules/instances/domain-check.js';
import { recordCertificates } from '../src/modules/instances/domains-store.js';
import { AlertsService } from '../src/modules/monitoring/alerts.service.js';
import { SecretBox } from '../src/modules/secrets/secret-box.js';
import { createTestApp, resetDatabase, sessionCookie } from './app.js';
import { SETUP_TOKEN } from './test-env.js';

// T-104. The Cloudflare calls go to the fakeapis service (ZILL_CLOUDFLARE_API_URL
// in compose.dev.yml), never to Cloudflare: `dc run --rm dev` starts it.
// Workers are off in tests (test-env.ts): queued domains runs stay queued.
const env = process.env as Record<string, string>;
const TOKEN = env.ZILL_DEV_CLOUDFLARE_TOKEN;
const ZONE = env.ZILL_DEV_CLOUDFLARE_ZONE;
const password = 'a long enough password';
const DAY = 24 * 60 * 60_000;

describe('integrations', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let queue: Queue;
  let owner: string;
  let admin: string;
  let developer: string;
  let outsider: string;
  let teamId: string;
  let shop: string;
  let other: string;
  /** Everything the API wrote to its output while this file ran. */
  const output: string[] = [];

  const api = (path = '') => `/teams/${teamId}/integrations${path}`;
  const sql = (query: string, params: unknown[] = []) =>
    ctx.dataSource.query(query, params) as Promise<Record<string, unknown>[]>;
  const list = async (cookie = owner) =>
    (await request(ctx.http).get(api()).set('Cookie', cookie).expect(200))
      .body as Record<string, unknown>[];
  const put = (body: object, cookie = owner) =>
    request(ctx.http).put(api('/cloudflare')).set('Cookie', cookie).send(body);
  const test = (cookie = owner) =>
    request(ctx.http).post(api('/cloudflare/test')).set('Cookie', cookie);
  const remove = (cookie = owner) =>
    request(ctx.http).delete(api('/cloudflare')).set('Cookie', cookie);

  beforeAll(async () => {
    expect(
      TOKEN,
      'ZILL_DEV_CLOUDFLARE_TOKEN, from compose.dev.yml',
    ).toBeTruthy();
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);
      vi.spyOn(stream, 'write').mockImplementation(((
        chunk: unknown,
        ...rest: never[]
      ) => {
        output.push(String(chunk));
        return write(chunk as string, ...rest);
      }) as typeof stream.write);
    }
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
    const otherTeamId = await newTeam('Other');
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
    outsider = await join(otherTeamId, 'owner', 'outsider@example.test');
    await request(ctx.http)
      .patch(`/teams/${teamId}`)
      .set('Cookie', owner)
      .send({
        baseDomain: 'zill.test',
        tls: 'letsencrypt',
        tlsEmail: 'ops@acme.test',
      })
      .expect(200);
    const serverId = (
      await request(ctx.http)
        .post(`/teams/${teamId}/servers`)
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'testserver', user: 'ubuntu' })
    ).body.id;
    await sql(`UPDATE servers SET status = 'ready' WHERE id = $1`, [serverId]);
    const create = async (name: string) =>
      (
        await request(ctx.http)
          .post(`/teams/${teamId}/instances`)
          .set('Cookie', owner)
          .send({ name, serverId, odooVersion: '17.0' })
          .expect(201)
      ).body.instance.id as string;
    shop = await create('shop');
    other = await create('other');
    // What the engine leaves after shop's creation; other never got a database.
    await sql(
      `UPDATE runs SET status = 'success' WHERE id IN (SELECT run_id FROM updates WHERE instance_id = $1)`,
      [shop],
    );
    await sql(
      `UPDATE instances SET status = 'running', current_update_id =
         (SELECT id FROM updates WHERE instance_id = $1) WHERE id = $1`,
      [shop],
    );
    await sql(
      `UPDATE runs SET status = 'failed' WHERE id IN (SELECT run_id FROM updates WHERE instance_id = $1)`,
      [other],
    );
    await sql(`UPDATE instances SET status = 'failed' WHERE id = $1`, [other]);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await ctx.app.close();
  });

  it('is for owners and admins only, the list included', async () => {
    expect(await list()).toEqual([]);
    expect(await list(admin)).toEqual([]);
    await request(ctx.http).get(api()).set('Cookie', developer).expect(403);
    await put({ token: TOKEN }, developer).expect(403);
    await test(developer).expect(403);
    await remove(developer).expect(403);
    // Another team's: not found.
    await request(ctx.http).get(api()).set('Cookie', outsider).expect(404);
    await put({ token: TOKEN }, outsider).expect(404);
    await request(ctx.http).get(api()).expect(401);
    expect(await sql('SELECT 1 FROM team_integrations')).toEqual([]);
  });

  it('refuses a token Cloudflare refuses, or that is not a token, and stores nothing', async () => {
    let res = await put({ token: 'not-the-dev-token' }).expect(422);
    expect(res.body.message).toBe('Cloudflare refused the token');
    // The fake's check is exact: the token in capitals is another token.
    res = await put({ token: TOKEN.toUpperCase() }).expect(422);
    expect(res.body.message).toBe('Cloudflare refused the token');
    expect(JSON.stringify(res.body)).not.toContain(TOKEN.toUpperCase());

    res = await put({ token: `${TOKEN} with spaces` }).expect(400);
    expect(res.body.message).toEqual([
      'token must be a Cloudflare API token: printable characters without spaces',
    ]);
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    await put({}).expect(400);
    await put({ token: TOKEN, zones: ['x'] }).expect(400);
    await put({ token: 'x'.repeat(256) }).expect(400);
    expect(await sql('SELECT 1 FROM team_integrations')).toEqual([]);
  });

  it('adds the token once Cloudflare accepts it: encrypted, with its zones, never shown again', async () => {
    const res = await put({ token: TOKEN }, admin).expect(200);
    expect(res.body).toEqual({
      kind: 'cloudflare',
      testedAt: expect.any(String),
      testError: null,
      zones: [ZONE],
      addedAt: expect.any(String),
    });
    expect(await list()).toEqual([res.body]);
    expect(JSON.stringify(await list())).not.toContain(TOKEN);
    const [row] = await sql(
      'SELECT team_id, kind, token FROM team_integrations',
    );
    expect(row.team_id).toBe(teamId);
    expect(row.token).not.toContain(TOKEN);
    expect(ctx.app.get(SecretBox).decrypt(row.token as string)).toBe(TOKEN);
  });

  it('tests the token again, recording a failure, and replaces it', async () => {
    let res = await test(admin).expect(200);
    expect(res.body).toMatchObject({ testError: null, zones: [ZONE] });
    const [{ added_at: addedAt }] = await sql(
      'SELECT added_at FROM team_integrations',
    );

    // A token Cloudflare no longer takes, as if revoked.
    await sql('UPDATE team_integrations SET token = $1', [
      ctx.app.get(SecretBox).encrypt('a-revoked-token'),
    ]);
    res = await test().expect(200);
    expect(res.body).toMatchObject({
      testError: 'Cloudflare refused the token',
      zones: [],
    });
    expect((await list())[0]).toMatchObject({
      testError: 'Cloudflare refused the token',
    });

    // Replacing it: one row still, tested, with a new time.
    res = await put({ token: TOKEN }).expect(200);
    expect(res.body).toMatchObject({ testError: null, zones: [ZONE] });
    const rows = await sql('SELECT added_at FROM team_integrations');
    expect(rows).toHaveLength(1);
    expect((rows[0].added_at as Date).getTime()).toBeGreaterThan(
      (addedAt as Date).getTime(),
    );
  });

  it('removes the token', async () => {
    await remove(admin).expect(204);
    expect(await list()).toEqual([]);
    await remove().expect(404);
    await test().expect(404);
  });

  it('records how each certificate was proven: only when certbot got it in the run', async () => {
    await sql(
      `INSERT INTO instance_domains (instance_id, name) VALUES ($1, 'www.cf.zill.test')`,
      [shop],
    );
    const db = ctx.dataSource.manager;
    const report = (certificate: string, error: string | null = null) => [
      {
        name: 'www.cf.zill.test',
        certificate,
        expires_at: certificate === 'failed' ? null : '2027-03-17T14:00:00Z',
        error,
      },
    ];
    const proof = async () =>
      (
        await sql(
          `SELECT certificate_challenge FROM instance_domains WHERE name = 'www.cf.zill.test'`,
        )
      )[0].certificate_challenge;
    const cloudflare = { 'www.cf.zill.test': 'cloudflare' as const };

    // A first certificate: proven as this run asked.
    await recordCertificates(db, shop, report('issued'), {
      challenges: cloudflare,
    });
    expect(await proof()).toBe('cloudflare');
    // Kept as it was by a run that asked for nothing, whatever its challenge.
    await recordCertificates(db, shop, report('issued'));
    expect(await proof()).toBe('cloudflare');
    // A renewal over HTTP, after the token went: back to http.
    await recordCertificates(db, shop, report('issued'), {
      renewed: ['www.cf.zill.test'],
    });
    expect(await proof()).toBe('http');
    // A renewal that failed keeps the certificate, and how it was proven.
    await recordCertificates(
      db,
      shop,
      report('issued', 'DNS problem: NXDOMAIN looking up TXT'),
      { challenges: cloudflare, renewed: ['www.cf.zill.test'] },
    );
    expect(await proof()).toBe('http');
    // No certificate: none.
    await recordCertificates(db, shop, report('failed', 'NXDOMAIN'), {
      challenges: cloudflare,
    });
    expect(await proof()).toBeNull();
  });

  it('queues one renewal run per instance for its Cloudflare certificates with less than 30 days, never a second', async () => {
    const probe = new CertificateProbe(
      ctx.dataSource,
      ctx.app.get(AlertsService),
      ctx.app.get(ActivityService),
      ctx.app.get(DnsResolver),
      queue,
    );
    const now = new Date();
    const inDays = (days: number) => new Date(now.getTime() + days * DAY);
    const certificate = (name: string, challenge: string, days: number) =>
      sql(
        `UPDATE instance_domains SET certificate = 'issued', certificate_error = NULL,
           certificate_challenge = $2, certificate_expires_at = $3 WHERE name = $1`,
        [name, challenge, inDays(days)],
      );
    await sql(
      `INSERT INTO instance_domains (instance_id, name) VALUES ($1, 'api.cf.zill.test'), ($1, 'old.cf.zill.test'), ($2, 'cf.zill.test')`,
      [shop, other],
    );
    await certificate('www.cf.zill.test', 'cloudflare', 10);
    await certificate('old.cf.zill.test', 'cloudflare', -1);
    await certificate('api.cf.zill.test', 'cloudflare', 45);
    // certbot's timer renews these.
    await certificate('shop.zill.test', 'http', 5);
    // other has no database: nothing runs on it.
    await certificate('cf.zill.test', 'cloudflare', 5);
    const ids = Object.fromEntries(
      (
        await sql(
          `SELECT id, name FROM instance_domains WHERE instance_id = $1`,
          [shop],
        )
      ).map((r) => [r.name, r.id]),
    );
    const jobs = async () =>
      (await queue.getJobs(['waiting'])).filter(
        (j) => j.name === INSTANCE_DOMAINS,
      );

    // The token was removed above: Cloudflare certificates are still renewed.
    expect(await sql('SELECT 1 FROM team_integrations')).toEqual([]);
    expect(await probe.queueRenewals(now)).toBe(1);
    const [job] = await jobs();
    expect(job.data).toEqual({
      instanceId: shop,
      runId: expect.any(String),
      renew: [ids['old.cf.zill.test'], ids['www.cf.zill.test']],
    });
    expect(job.id).toBe(job.data.runId);
    const [run] = await sql(
      `SELECT r.playbook, r.status, r.created_by, i.domains_run_id
       FROM runs r JOIN instances i ON i.domains_run_id = r.id WHERE i.id = $1`,
      [shop],
    );
    expect(run).toEqual({
      playbook: 'instance_domains',
      status: 'queued',
      created_by: null,
      domains_run_id: job.data.runId,
    });
    const [activity] = await sql(
      `SELECT message, actor_id FROM activities WHERE kind = 'domains.queued' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(activity).toEqual({
      message:
        "Renewal of 2 certificates through Cloudflare's DNS queued for shop",
      actor_id: null,
    });

    // Never a second while it is queued or running.
    expect(await probe.queueRenewals(now)).toBe(0);
    await sql(`UPDATE runs SET status = 'running' WHERE id = $1`, [
      job.data.runId,
    ]);
    expect(await probe.queueRenewals(now)).toBe(0);
    expect(await jobs()).toHaveLength(1);
    // Nor while anything else runs on the instance, such as an update.
    await sql(`UPDATE runs SET status = 'failed' WHERE id = $1`, [
      job.data.runId,
    ]);
    await sql(
      `UPDATE runs SET status = 'queued' WHERE id IN (SELECT run_id FROM updates WHERE instance_id = $1)`,
      [shop],
    );
    expect(await probe.queueRenewals(now)).toBe(0);
    await sql(
      `UPDATE runs SET status = 'success' WHERE id IN (SELECT run_id FROM updates WHERE instance_id = $1)`,
      [shop],
    );
    // Once it ended, and still due: the next day's check renews again.
    expect(await probe.queueRenewals(now)).toBe(1);
    expect(await jobs()).toHaveLength(2);
    await sql(
      `UPDATE runs SET status = 'success' WHERE id = (SELECT domains_run_id FROM instances WHERE id = $1)`,
      [shop],
    );

    // Renewed: not due any more.
    await certificate('www.cf.zill.test', 'cloudflare', 89);
    await certificate('old.cf.zill.test', 'http', 89);
    expect(await probe.queueRenewals(now)).toBe(0);
    // Only on Let's Encrypt.
    await certificate('www.cf.zill.test', 'cloudflare', 3);
    await request(ctx.http)
      .patch(`/teams/${teamId}`)
      .set('Cookie', owner)
      .send({ tls: 'none' })
      .expect(200);
    expect(await probe.queueRenewals(now)).toBe(0);
  });

  it('never wrote the token anywhere it keeps or prints', async () => {
    for (const table of [
      'activities',
      'notifications',
      'runs',
      'team_integrations',
      'instance_domains',
    ])
      expect(
        await sql(`SELECT 1 FROM ${table} t WHERE t::text LIKE $1`, [
          `%${TOKEN}%`,
        ]),
        table,
      ).toEqual([]);
    expect(output.join('')).not.toContain(TOKEN);
  });
});
