import { createPublicKey, verify } from 'node:crypto';
import request from 'supertest';
import type { ExecResult } from '../src/engine/ssh/ssh-exec.js';
import { SshExec } from '../src/engine/ssh/ssh-exec.js';
import { odooUsersCommand } from '../src/modules/login-links/odoo-users.js';
import { createTestApp, resetDatabase, sessionCookie } from './app.js';
import { SETUP_TOKEN } from './test-env.js';

// T-107: an instance's Odoo users and login links, through the API. SSH is a
// stand-in that answers what psql would print; the engine's deploy spec
// reads a real database and follows a real link.
const password = 'a long enough password';
const HOST_KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';

/** What psql prints for these rows: base64 of their JSON, wrapped as Postgres's encode() does. */
const psqlOutput = (rows: object[]) =>
  `${(
    Buffer.from(JSON.stringify(rows), 'utf8')
      .toString('base64')
      .match(/.{1,76}/g) ?? ['']
  ).join('\n')}\n`;
const AWKWARD = 'o\'brien "x"\t,;|@example.test';
const ROWS = [
  {
    login: 'zoe@example.test',
    name: 'Zoë\nNew line',
    share: false,
    admin: false,
  },
  {
    login: 'portal@example.test',
    name: 'Paula Portal',
    share: true,
    admin: false,
  },
  { login: AWKWARD, name: 'Brien, "O"', share: false, admin: false },
  { login: 'admin', name: 'Mitchell Admin', share: false, admin: true },
];

describe('login links: the users, the link and its Activity', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let owner: string;
  let admin: string;
  let developer: string;
  let outsider: string;
  let teamId: string;
  let otherTeamId: string;
  let serverId: string;
  let adminUserId: string;
  /** The stand-in's next answer, and every command it was given. */
  let answer: ExecResult;
  const calls: { command: string[]; timeoutMs?: number }[] = [];
  const ssh = {
    run: (
      _target: unknown,
      command: string[],
      options: { timeoutMs?: number } = {},
    ) => {
      calls.push({ command, timeoutMs: options.timeoutMs });
      return Promise.resolve(answer);
    },
  };

  const api = (path = '', team = teamId) => `/teams/${team}/instances${path}`;
  const users = (id: string, cookie = owner, team = teamId) =>
    request(ctx.http)
      .get(api(`/${id}/odoo-users`, team))
      .set('Cookie', cookie);
  const link = (id: string, body: object, cookie = owner, team = teamId) =>
    request(ctx.http)
      .post(api(`/${id}/login-links`, team))
      .set('Cookie', cookie)
      .send(body);
  const detail = async (id: string) =>
    (
      await request(ctx.http)
        .get(api(`/${id}`))
        .set('Cookie', owner)
        .expect(200)
    ).body.loginLinks as {
      available: boolean;
      code: string | null;
      reason: string | null;
    };
  const set = (id: string, fields: string, params: unknown[] = []) =>
    ctx.dataSource.query(`UPDATE instances SET ${fields} WHERE id = $1`, [
      id,
      ...params,
    ]);
  /** A new instance with a database and the login lines, as a successful deploy leaves it. */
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
    await set(
      id,
      `status = 'running', login_ready = true, current_update_id =
         (SELECT id FROM updates WHERE instance_id = $1 LIMIT 1)`,
    );
    return id;
  };
  const activities = (instanceId: string) =>
    ctx.dataSource.query(
      `SELECT kind, message, link, actor_id, server_id FROM activities
       WHERE instance_id = $1 AND kind = 'instance.logged_in' ORDER BY id`,
      [instanceId],
    ) as Promise<Record<string, unknown>[]>;
  const decode = (part: string) => Buffer.from(part, 'base64url');

  beforeAll(async () => {
    ctx = await createTestApp((builder) =>
      builder.overrideProvider(SshExec).useValue(ssh),
    );
    await resetDatabase(ctx.dataSource);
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
    const join = async (team: string, role: string, name: string) => {
      const { token } = (
        await request(ctx.http)
          .post(`/teams/${team}/invites`)
          .set('Cookie', owner)
          .send({ role })
      ).body;
      return sessionCookie(
        await request(ctx.http)
          .post(`/invites/${token}/accept`)
          .send({
            name,
            email: `${role}.${team.slice(0, 4)}@example.test`,
            password,
          }),
      );
    };
    admin = await join(teamId, 'admin', 'Ada Admin');
    developer = await join(teamId, 'developer', 'Dev');
    outsider = await join(otherTeamId, 'admin', 'Outsider');
    [{ id: adminUserId }] = await ctx.dataSource.query(
      `SELECT id FROM users WHERE name = 'Ada Admin'`,
    );
    serverId = (
      await request(ctx.http)
        .post(`/teams/${teamId}/servers`)
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'testserver', user: 'ubuntu' })
    ).body.id as string;
    await ctx.dataSource.query(
      `UPDATE servers SET status = 'ready', host_key = $2 WHERE id = $1`,
      [serverId, HOST_KEY],
    );
    await request(ctx.http)
      .patch(`/teams/${teamId}`)
      .set('Cookie', owner)
      .send({ baseDomain: 'zill.test' })
      .expect(200);
  });

  beforeEach(() => {
    calls.length = 0;
    answer = { exitCode: 0, stdout: psqlOutput(ROWS), stderr: '' };
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists the active users for owners and admins, admin first, read now as the instance user', async () => {
    const shop = await instance('shop', true);
    for (const cookie of [owner, admin]) {
      const res = await users(shop, cookie).expect(200);
      expect(res.body).toEqual({
        users: [
          { login: 'admin', name: 'Mitchell Admin', kind: 'internal' },
          { login: AWKWARD, name: 'Brien, "O"', kind: 'internal' },
          {
            login: 'portal@example.test',
            name: 'Paula Portal',
            kind: 'portal',
          },
          {
            login: 'zoe@example.test',
            name: 'Zoë\nNew line',
            kind: 'internal',
          },
        ],
        truncated: false,
      });
    }
    expect(calls).toEqual([
      { command: odooUsersCommand(shop), timeoutMs: 15_000 },
      { command: odooUsersCommand(shop), timeoutMs: 15_000 },
    ]);

    // While stopped too: Postgres still runs.
    await set(shop, `status = 'stopped'`);
    await users(shop).expect(200);
    await set(shop, `status = 'running'`);
  });

  it('is for owners and admins only, in their own team', async () => {
    const shop = (
      await ctx.dataSource.query(`SELECT id FROM instances WHERE name = 'shop'`)
    )[0].id as string;
    await users(shop, developer).expect(403);
    await link(shop, { login: 'admin' }, developer).expect(403);
    await users(shop, outsider).expect(404);
    await link(shop, { login: 'admin' }, outsider).expect(404);
    await users(shop, outsider, otherTeamId).expect(404);
    await link(shop, { login: 'admin' }, outsider, otherTeamId).expect(404);
    await users('zzzzzzzz').expect(404);
    await link('zzzzzzzz', { login: 'admin' }).expect(404);
    await users('../../x').expect(404);
    expect(calls).toEqual([]);
    expect(await activities(shop)).toEqual([]);
  });

  it('makes a signed one-time link, on the main domain, and records it in Activity', async () => {
    const shop = (
      await ctx.dataSource.query(`SELECT id FROM instances WHERE name = 'shop'`)
    )[0].id as string;
    const before = Math.floor(Date.now() / 1000);
    const res = await link(shop, { login: 'admin' }, admin).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'url']);
    // The login is checked against the database now, not taken on trust.
    expect(calls).toEqual([
      { command: odooUsersCommand(shop), timeoutMs: 15_000 },
    ]);

    const url = new URL(res.body.url as string);
    expect(`${url.protocol}//${url.host}${url.pathname}`).toBe(
      'http://shop.zill.test/zillsh/login',
    );
    expect([...url.searchParams.keys()]).toEqual(['token']);
    const token = url.searchParams.get('token') as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const [payload, signature] = token.split('.');
    const claims = JSON.parse(decode(payload).toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(Object.keys(claims)).toEqual(['i', 'd', 'l', 'e', 'n']);
    expect(claims).toMatchObject({ i: shop, d: `zill_${shop}`, l: 'admin' });
    expect(claims.e).toBeGreaterThanOrEqual(before + 60);
    expect(claims.e).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 60);
    expect(new Date(res.body.expiresAt as string).getTime()).toBe(
      (claims.e as number) * 1000,
    );
    expect(decode(claims.n as string)).toHaveLength(16);
    // Signed by Zillsh's one key, whose public half is what servers get.
    const [{ public_key }] = await ctx.dataSource.query(
      'SELECT public_key FROM login_key',
    );
    const publicKey = createPublicKey({
      key: {
        kty: 'OKP',
        crv: 'Ed25519',
        x: Buffer.from(public_key as string, 'base64').toString('base64url'),
      },
      format: 'jwk',
    });
    expect(verify(null, decode(payload), publicKey, decode(signature))).toBe(
      true,
    );

    // Activity names who, where and as whom; never the link.
    expect(await activities(shop)).toEqual([
      {
        kind: 'instance.logged_in',
        message: 'Ada Admin logged in to shop as admin',
        link: `/teams/${teamId}/instances/${shop}`,
        actor_id: adminUserId,
        server_id: serverId,
      },
    ]);
    const feed = await request(ctx.http)
      .get(`/teams/${teamId}/activity?instanceId=${shop}`)
      .set('Cookie', owner)
      .expect(200);
    expect(feed.body[0]).toMatchObject({
      kind: 'instance.logged_in',
      message: 'Ada Admin logged in to shop as admin',
      actor: { id: adminUserId, name: 'Ada Admin' },
    });
    expect(JSON.stringify(feed.body)).not.toContain(payload);

    // Each link is new: another nonce, another token.
    const again = await link(shop, { login: 'admin' }).expect(200);
    expect(again.body.url).not.toBe(res.body.url);
  });

  it('takes any listed login exactly, and https once the main domain has its certificate', async () => {
    const shop = (
      await ctx.dataSource.query(`SELECT id FROM instances WHERE name = 'shop'`)
    )[0].id as string;
    await ctx.dataSource.query(
      `UPDATE teams SET tls = 'letsencrypt', tls_email = 'ops@example.test' WHERE id = $1`,
      [teamId],
    );
    await ctx.dataSource.query(
      `UPDATE instance_domains SET certificate = 'issued' WHERE instance_id = $1 AND main`,
      [shop],
    );
    const res = await link(shop, { login: AWKWARD }).expect(200);
    const url = new URL(res.body.url as string);
    expect(url.origin).toBe('https://shop.zill.test');
    const [payload] = (url.searchParams.get('token') as string).split('.');
    expect(JSON.parse(decode(payload).toString('utf8')).l).toBe(AWKWARD);
    // The control characters of a login become spaces in Activity's one line.
    expect((await activities(shop)).at(-1)?.message).toBe(
      `Owner logged in to shop as o'brien "x" ,;|@example.test`,
    );
    await ctx.dataSource.query(`UPDATE teams SET tls = 'none' WHERE id = $1`, [
      teamId,
    ]);
  });

  it('refuses a login that is not an active user of the database now', async () => {
    const shop = (
      await ctx.dataSource.query(`SELECT id FROM instances WHERE name = 'shop'`)
    )[0].id as string;
    const count = (await activities(shop)).length;
    for (const login of ['public', '__system__', 'Admin', ' admin', 'nobody'])
      expect((await link(shop, { login }).expect(400)).body.message).toBe(
        'This instance has no active user with that login',
      );
    await link(shop, {}).expect(400);
    await link(shop, { login: '' }).expect(400);
    await link(shop, { login: 'x'.repeat(513) }).expect(400);
    await link(shop, { login: 'admin', extra: true }).expect(400);
    // Listed a moment ago, deactivated since: the database decides.
    answer = {
      exitCode: 0,
      stdout: psqlOutput(ROWS.filter((r) => r.login !== 'admin')),
      stderr: '',
    };
    await link(shop, { login: 'admin' }).expect(400);
    expect((await activities(shop)).length).toBe(count);
  });

  it('answers 503 plainly when the users cannot be read', async () => {
    const shop = (
      await ctx.dataSource.query(`SELECT id FROM instances WHERE name = 'shop'`)
    )[0].id as string;
    const cases: [ExecResult, string][] = [
      [
        { exitCode: null, stdout: '', stderr: '' },
        'The server did not answer within 15 seconds',
      ],
      [
        { exitCode: 255, stdout: '', stderr: 'Connection refused' },
        'Could not reach the server',
      ],
      [
        {
          exitCode: 2,
          stdout: '',
          stderr: 'psql: error: database "zill_x" does not exist',
        },
        "Could not read the users from the instance's database",
      ],
      [
        { exitCode: 0, stdout: 'garbage', stderr: '' },
        "Could not read the users from the instance's database",
      ],
    ];
    for (const [result, message] of cases) {
      answer = result;
      for (const res of [
        await users(shop).expect(503),
        await link(shop, { login: 'admin' }).expect(503),
      ]) {
        expect(res.body.message).toBe(message);
        // Never psql's own words, which could name anything.
        expect(JSON.stringify(res.body)).not.toContain('does not exist');
      }
    }
  });

  it('says on the instance whether links are available, and refuses with the same code and sentence', async () => {
    const shop = (
      await ctx.dataSource.query(`SELECT id FROM instances WHERE name = 'shop'`)
    )[0].id as string;
    expect(await detail(shop)).toEqual({
      available: true,
      code: null,
      reason: null,
    });
    const refused = async (code: string, reason: string) => {
      expect(await detail(shop)).toEqual({ available: false, code, reason });
      const res = await link(shop, { login: 'admin' }).expect(409);
      expect(res.body).toEqual({
        statusCode: 409,
        error: 'Conflict',
        code,
        message: reason,
      });
    };

    // An instance whose odoo.conf hasn't the lines yet: existing ones until their next deploy or restart.
    await set(shop, 'login_ready = false');
    await refused(
      'not_ready',
      "Available after the instance's next deploy or restart",
    );
    await users(shop).expect(200); // the list still reads
    await set(shop, 'login_ready = true');

    await set(shop, `status = 'stopped'`);
    await refused('stopped', 'Start the instance first');
    await set(shop, `status = 'running'`);

    // Odoo down for a run: an update or restore running (status), or a
    // settings, restart, Stop or Start run running.
    await set(shop, `status = 'updating'`);
    const busy =
      'Odoo is restarting for a run on this instance: log in once it finishes';
    await refused('busy', busy);
    await set(shop, `status = 'running'`);
    const [{ id: runId }] = await ctx.dataSource.query(
      `INSERT INTO runs (server_id, playbook, status) VALUES ($1, 'instance_configure', 'queued') RETURNING id`,
      [serverId],
    );
    await set(shop, 'restart_run_id = $2', [runId]);
    // Queued: Odoo still runs.
    expect((await detail(shop)).available).toBe(true);
    await ctx.dataSource.query(
      `UPDATE runs SET status = 'running' WHERE id = $1`,
      [runId],
    );
    await refused('busy', busy);
    // A backup or domains run leaves Odoo up.
    await ctx.dataSource.query(
      `UPDATE runs SET status = 'success' WHERE id = $1`,
      [runId],
    );
    const [{ id: domainsRun }] = await ctx.dataSource.query(
      `INSERT INTO runs (server_id, playbook, status) VALUES ($1, 'instance_domains', 'running') RETURNING id`,
      [serverId],
    );
    await set(shop, 'domains_run_id = $2', [domainsRun]);
    expect((await detail(shop)).available).toBe(true);
    await ctx.dataSource.query(
      `UPDATE runs SET status = 'success' WHERE id = $1`,
      [domainsRun],
    );

    // No database yet, and being removed: the list refuses too.
    await set(shop, 'current_update_id = NULL');
    await refused(
      'no_database',
      'This instance has no database yet: log in once an update created it',
    );
    expect((await users(shop).expect(409)).body.code).toBe('no_database');
    await set(
      shop,
      `current_update_id = (SELECT id FROM updates WHERE instance_id = $1 LIMIT 1), status = 'removing'`,
    );
    await refused('removing', 'This instance is being removed');
    expect((await users(shop).expect(409)).body.code).toBe('removing');
    await set(shop, `status = 'running'`);

    // A server whose host key isn't trusted is never reached.
    await ctx.dataSource.query(
      'UPDATE servers SET host_key = NULL WHERE id = $1',
      [serverId],
    );
    calls.length = 0;
    await users(shop).expect(409);
    await link(shop, { login: 'admin' }).expect(409);
    expect(calls).toEqual([]);
    await ctx.dataSource.query(
      'UPDATE servers SET host_key = $2 WHERE id = $1',
      [serverId, HOST_KEY],
    );
    await link(shop, { login: 'admin' }).expect(200);
  });

  it('starts a new instance without the login lines', async () => {
    const id = (
      await request(ctx.http)
        .post(api())
        .set('Cookie', owner)
        .send({ name: 'fresh', serverId, odooVersion: '17.0' })
        .expect(201)
    ).body.instance as { id: string; loginLinks: unknown };
    expect(id.loginLinks).toEqual({
      available: false,
      code: 'no_database',
      reason:
        'This instance has no database yet: log in once an update created it',
    });
    expect(
      (
        await ctx.dataSource.query(
          'SELECT login_ready FROM instances WHERE id = $1',
          [id.id],
        )
      )[0].login_ready,
    ).toBe(false);
  });
});
