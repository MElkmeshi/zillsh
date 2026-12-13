import request from 'supertest';
import { createTestApp, resetDatabase, sessionCookie } from './app.js';
import { SETUP_TOKEN } from './test-env.js';

const password = 'a long enough password';

describe('GET /about', { timeout: 60_000 }, () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let owner: string;
  let team: string;
  let other: string;

  const sql = (query: string, params: unknown[] = []) =>
    ctx.dataSource.query(query, params) as Promise<{ id: string }[]>;
  const server = async (teamId: string, name: string) =>
    (
      await sql(
        `INSERT INTO servers (team_id, name, host, ssh_user, private_key, public_key, status)
         VALUES ($1, $2, 'db7.example.test', 'ubuntu', 'encrypted', 'ssh-ed25519 AAAA', 'ready') RETURNING id`,
        [teamId, name],
      )
    )[0].id;

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.dataSource);
    owner = sessionCookie(
      await request(ctx.http).post('/setup').send({
        name: 'Owner',
        email: 'owner@example.test',
        password,
        token: SETUP_TOKEN,
      }),
    );
    team = (
      await request(ctx.http)
        .post('/teams')
        .set('Cookie', owner)
        .send({ name: 'Acme' })
        .expect(201)
    ).body.id;
    // Another team, which the owner is not a member of.
    other = (
      await sql(`INSERT INTO teams (name) VALUES ('Other') RETURNING id`)
    )[0].id;
    const web = await server(team, 'web-1');
    await server(team, 'web-2');
    await server(other, 'theirs');
    await sql(
      `INSERT INTO instances (id, team_id, name, server_id, odoo_version, hostname, status, http_port, gevent_port)
       VALUES ('shop0001', $1, 'shop', $2, '17.0', 'shop.zill.test', 'running', 8100, 8101)`,
      [team, web],
    );
  });

  afterAll(() => ctx.app.close());

  it('needs a session', () => request(ctx.http).get('/about').expect(401));

  it("gives the version, the build, how it runs and what it runs on, and the licenses, but no team's counts without a team", async () => {
    const { body } = await request(ctx.http)
      .get('/about')
      .set('Cookie', owner)
      .expect(200);
    expect(body).toMatchObject({
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      mode: 'development', // ZILL_MODE is unset in the dev stack
      node: process.versions.node,
      postgres: expect.stringMatching(/^\d+(\.\d+)?$/),
      redis: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      ansibleCore: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      servers: null,
      instances: null,
    });
    expect(Array.isArray(body.packages)).toBe(true);
    expect(body.serverTools).toContainEqual({
      name: 'Odoo',
      license: 'LGPL-3.0',
      url: 'https://github.com/odoo/odoo',
    });
    expect(body.serverTools).toHaveLength(8);
  });

  it("counts the current team's servers and instances, and only that team's", async () => {
    const { body } = await request(ctx.http)
      .get(`/about?teamId=${team}`)
      .set('Cookie', owner)
      .expect(200);
    expect(body).toMatchObject({ servers: 2, instances: 1 });
  });

  it("is 404 for another team's id, and 400 for what isn't an id or an unknown parameter", async () => {
    await request(ctx.http)
      .get(`/about?teamId=${other}`)
      .set('Cookie', owner)
      .expect(404);
    await request(ctx.http)
      .get('/about?teamId=acme')
      .set('Cookie', owner)
      .expect(400);
    await request(ctx.http)
      .get('/about?verbose=1')
      .set('Cookie', owner)
      .expect(400);
  });

  it('never shows a path, a host name or a secret', async () => {
    const { text } = await request(ctx.http)
      .get(`/about?teamId=${team}`)
      .set('Cookie', owner)
      .expect(200);
    for (const leak of [
      '/workspace',
      '/opt/',
      '/keys',
      'node_modules',
      'example.test',
      'zill.test',
      'postgres:',
      'redis:',
      'encrypted',
    ])
      expect(text).not.toContain(leak);
  });
});
