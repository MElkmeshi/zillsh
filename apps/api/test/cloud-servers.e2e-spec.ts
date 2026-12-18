import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { ENGINE_QUEUE } from '../src/engine/engine.module.js';
import { CloudProviders } from '../src/modules/integrations/cloud-providers.js';
import { SecretBox } from '../src/modules/secrets/secret-box.js';
import { createTestApp, resetDatabase, sessionCookie } from './app.js';
import { SETUP_TOKEN } from './test-env.js';

// T-110 (M23). The providers' calls go to the fakeapis service
// (ZILL_HETZNER_API_URL and ZILL_DIGITALOCEAN_API_URL in compose.dev.yml), which
// `dc run --rm dev` starts; nothing here needs cloudserver. Workers are off in
// tests (test-env.ts): queued jobs stay queued. The engine's
// server-create*.spec.ts run the job itself.
const env = process.env as Record<string, string>;
const HETZNER = env.ZILL_DEV_HETZNER_TOKEN;
const DIGITALOCEAN = env.ZILL_DEV_DIGITALOCEAN_TOKEN;
const password = 'a long enough password';
/** Firewall names are unique in the fake's memory, which outlives a run. */
const unique = () => `zt-${Date.now().toString(36)}`;

describe('cloud providers: integrations, creating and removing servers', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let queue: Queue;
  let owner: string;
  let admin: string;
  let developer: string;
  let outsider: string;
  let teamId: string;
  /** Everything the API wrote to its output while this file ran. */
  const output: string[] = [];

  const team = (path: string, id = teamId) => `/teams/${id}${path}`;
  const sql = (query: string, params: unknown[] = []) =>
    ctx.dataSource.query(query, params) as Promise<Record<string, unknown>[]>;
  const put = (provider: string, token: string, cookie = owner) =>
    request(ctx.http)
      .put(team(`/integrations/${provider}`))
      .set('Cookie', cookie)
      .send({ token });
  const get = (path: string, cookie = owner) =>
    request(ctx.http).get(team(path)).set('Cookie', cookie);
  const create = (body: object, cookie = owner, id = teamId) =>
    request(ctx.http)
      .post(team('/servers/create', id))
      .set('Cookie', cookie)
      .send(body);
  const hetznerServer = { provider: 'hetzner', region: 'fsn1', size: 'cpx22' };

  beforeAll(async () => {
    expect(
      HETZNER,
      'ZILL_DEV_HETZNER_TOKEN, from compose.dev.yml',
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
    const join = async (id: string, role: string, email: string) => {
      const { token } = (
        await request(ctx.http)
          .post(`/teams/${id}/invites`)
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
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await ctx.app.close();
    // No token ever reached the API's output.
    const all = output.join('');
    expect(all).not.toContain(HETZNER);
    expect(all).not.toContain(DIGITALOCEAN);
  });

  it('connects Hetzner and DigitalOcean once each accepts its token: encrypted, never shown, owners and admins only', async () => {
    await put('hetzner', HETZNER, developer).expect(403);
    await request(ctx.http)
      .put(`/teams/${teamId}/integrations/hetzner`)
      .set('Cookie', outsider)
      .send({ token: HETZNER })
      .expect(404);
    await put('aws', HETZNER).expect(400);

    let res = await put('hetzner', 'not-the-dev-token').expect(422);
    expect(res.body.message).toBe('Hetzner refused the token');
    res = await put('digitalocean', 'not-the-dev-token').expect(422);
    expect(res.body.message).toBe('DigitalOcean refused the token');
    expect(await sql('SELECT 1 FROM team_integrations')).toEqual([]);

    res = await put('hetzner', HETZNER, admin).expect(200);
    expect(res.body).toEqual({
      kind: 'hetzner',
      testedAt: expect.any(String),
      testError: null,
      zones: [],
      addedAt: expect.any(String),
    });
    await put('digitalocean', DIGITALOCEAN).expect(200);
    const list = await get('/integrations').expect(200);
    expect(list.body.map((i: { kind: string }) => i.kind)).toEqual([
      'digitalocean',
      'hetzner',
    ]);
    expect(list.text).not.toContain(HETZNER);
    expect(list.text).not.toContain(DIGITALOCEAN);
    const rows = await sql(
      'SELECT kind, token FROM team_integrations ORDER BY kind',
    );
    expect(
      rows.map((r) => ctx.app.get(SecretBox).decrypt(r.token as string)),
    ).toEqual([DIGITALOCEAN, HETZNER]);
    expect(JSON.stringify(rows)).not.toContain(HETZNER);

    // Test: passes, then records a token the provider no longer takes.
    res = await request(ctx.http)
      .post(team('/integrations/hetzner/test'))
      .set('Cookie', owner)
      .expect(200);
    expect(res.body.testError).toBeNull();
    await sql(
      `UPDATE team_integrations SET token = $1 WHERE kind = 'hetzner'`,
      [ctx.app.get(SecretBox).encrypt('a-revoked-token')],
    );
    res = await request(ctx.http)
      .post(team('/integrations/hetzner/test'))
      .set('Cookie', owner)
      .expect(200);
    expect(res.body.testError).toBe('Hetzner refused the token');
    await put('hetzner', HETZNER).expect(200);
    await request(ctx.http)
      .post(team('/integrations/hetzner/test'))
      .set('Cookie', developer)
      .expect(403);
  });

  it('lists the regions, and the sizes in a region with at least 2 GB, from the provider', async () => {
    let res = await get('/integrations/hetzner/regions').expect(200);
    expect(res.body).toContainEqual({ name: 'fsn1', label: 'Falkenstein, DE' });
    res = await get('/integrations/hetzner/regions/fsn1/sizes').expect(200);
    const names = (body: { name: string }[]) => body.map((s) => s.name);
    expect(
      res.body.every((s: { memoryMb: number }) => s.memoryMb >= 2048),
    ).toBe(true);
    expect(res.body[0]).toEqual({
      name: 'cx23',
      cpus: 2,
      memoryMb: 4096,
      diskGb: 40,
      monthlyPrice: 3.49,
      currency: 'EUR',
    });
    // cpx12 has exactly 2 GB; cax21 is sold out in hel1.
    expect(names(res.body)).toContain('cpx12');
    expect(names(res.body)).toContain('cax21');
    res = await get('/integrations/hetzner/regions/hel1/sizes').expect(200);
    expect(names(res.body)).not.toContain('cax21');

    res = await get('/integrations/digitalocean/regions').expect(200);
    expect(res.body).toContainEqual({ name: 'fra1', label: 'Frankfurt 1' });
    expect(names(res.body)).not.toContain('sfo1'); // closed
    res = await get('/integrations/digitalocean/regions/fra1/sizes').expect(
      200,
    );
    // More than one page of DigitalOcean's: all 21 of 2 GB or more.
    expect(res.body).toHaveLength(21);
    expect(names(res.body)).not.toContain('s-1vcpu-1gb');
    expect(res.body[0]).toMatchObject({
      name: 's-1vcpu-2gb',
      memoryMb: 2048,
      monthlyPrice: 12,
      currency: 'USD',
    });

    res = await get('/integrations/hetzner/regions/xx1/sizes').expect(404);
    expect(res.body.message).toBe('Hetzner has no region xx1');
    await get('/integrations/hetzner/regions', developer).expect(403);
    await request(ctx.http)
      .get(`/teams/${teamId}/integrations/hetzner/regions`)
      .set('Cookie', outsider)
      .expect(404);
  });

  let serverId: string;

  it("creates a server: Zillsh's keys, its host key trusted, and a server.create job holding ids only", async () => {
    await create({ ...hetznerServer, name: 'web-1' }, developer).expect(403);
    // Another team, without a Hetzner token.
    const otherTeam = (
      await request(ctx.http).get('/teams').set('Cookie', outsider)
    ).body[0].id as string;
    let res = await create(
      { ...hetznerServer, name: 'web-1' },
      outsider,
      otherTeam,
    ).expect(409);
    expect(res.body.message).toBe(
      'Connect Hetzner first, in Settings → Integrations',
    );
    res = await create({ ...hetznerServer, name: 'web 1' }).expect(400);
    expect(res.body.message).toEqual([
      'name must be a host name: letters, digits and hyphens, at most 63, not starting or ending with a hyphen',
    ]);
    await create({ ...hetznerServer, name: 'web-1', host: 'x' }).expect(400);
    res = await create({
      ...hetznerServer,
      name: 'web-1',
      region: 'xx1',
    }).expect(422);
    expect(res.body.message).toBe('Hetzner has no region xx1');
    res = await create({
      provider: 'digitalocean',
      name: 'web-1',
      region: 'fra1',
      size: 's-1vcpu-1gb',
    }).expect(422);
    expect(res.body.message).toBe(
      'DigitalOcean has no size s-1vcpu-1gb with at least 2 GB of memory in fra1',
    );
    expect(await sql('SELECT 1 FROM servers')).toEqual([]);

    res = await create({ ...hetznerServer, name: 'web-1' }, admin).expect(201);
    serverId = res.body.id;
    expect(res.body).toMatchObject({
      name: 'web-1',
      host: '',
      port: 22,
      user: 'root',
      status: 'creating',
      provider: 'hetzner',
      providerId: null,
      region: 'fsn1',
      size: 'cpx22',
      thisServer: false,
      publicKey: expect.stringMatching(/^ssh-ed25519 \S+ zill$/),
      hostKeyFingerprint: expect.stringMatching(/^SHA256:/),
      latestRun: { playbook: 'server_create', status: 'queued' },
    });
    expect(res.text).not.toMatch(/PRIVATE KEY|privateKey|private_key/);
    const [row] = await sql(
      'SELECT private_key, host_key, host_private_key FROM servers WHERE id = $1',
      [serverId],
    );
    for (const key of [row.private_key, row.host_private_key])
      expect(key).toMatch(/^v1\./);
    expect(
      ctx.app.get(SecretBox).decrypt(row.host_private_key as string),
    ).toContain('OPENSSH PRIVATE KEY');
    expect(row.host_key).toMatch(/^ssh-ed25519 \S+$/);

    const job = await queue.getJob(res.body.latestRun.id);
    expect(job?.name).toBe('server.create');
    expect(job?.data).toEqual({ serverId, runId: res.body.latestRun.id });
    expect(
      await sql('SELECT kind, message FROM activities WHERE server_id = $1', [
        serverId,
      ]),
    ).toEqual([
      {
        kind: 'server.create_queued',
        message: 'Creation of server web-1 at Hetzner queued',
      },
    ]);

    // One name per team, ignoring case.
    res = await create({ ...hetznerServer, name: 'WEB-1' }).expect(409);
    expect(res.body.message).toBe('This team already has a server named WEB-1');
  });

  it('retries a failed creation through POST …/bootstrap, then bootstraps once created', async () => {
    const servers = (path = '') => team(`/servers/${serverId}${path}`);
    // A run is queued: no retry yet.
    await request(ctx.http)
      .post(servers('/bootstrap'))
      .set('Cookie', owner)
      .expect(409);
    // As a failed creation leaves it.
    await sql(`UPDATE runs SET status = 'failed' WHERE server_id = $1`, [
      serverId,
    ]);
    await sql(`UPDATE servers SET status = 'failed' WHERE id = $1`, [serverId]);
    let res = await request(ctx.http)
      .patch(servers())
      .set('Cookie', owner)
      .send({ name: 'web-2' })
      .expect(409);
    expect(res.body.message).toBe(
      "Server web-1 isn't created at Hetzner yet: retry its creation, or remove it",
    );

    res = await request(ctx.http)
      .post(servers('/bootstrap'))
      .set('Cookie', owner)
      .send({})
      .expect(202);
    expect(res.body).toMatchObject({
      playbook: 'server_create',
      status: 'queued',
    });
    let job = await queue.getJob(res.body.id);
    expect(job?.name).toBe('server.create');
    expect(job?.data).toEqual({ serverId, runId: res.body.id });
    expect((await get(`/servers/${serverId}`).expect(200)).body.status).toBe(
      'creating',
    );

    // Created, then its bootstrap failed: Retry is a bootstrap again.
    await sql(`UPDATE runs SET status = 'success' WHERE id = $1`, [
      res.body.id,
    ]);
    await sql(`UPDATE servers SET status = 'failed' WHERE id = $1`, [serverId]);
    res = await request(ctx.http)
      .post(servers('/bootstrap'))
      .set('Cookie', owner)
      .send({})
      .expect(202);
    expect(res.body).toMatchObject({ playbook: 'server_bootstrap' });
    job = await queue.getJob(res.body.id);
    expect(job?.name).toBe('server.bootstrap');
    await sql(`UPDATE runs SET status = 'failed' WHERE id = $1`, [res.body.id]);
  });

  it('refuses to remove an integration while servers created through it exist', async () => {
    const res = await request(ctx.http)
      .delete(team('/integrations/hetzner'))
      .set('Cookie', owner)
      .expect(409);
    expect(res.body.message).toBe(
      'Remove the server created through Hetzner first',
    );
    await request(ctx.http)
      .delete(team('/integrations/hetzner'))
      .set('Cookie', developer)
      .expect(403);
  });

  it('removes a server, deleting its machine and firewall only when asked; a refusal still removes it', async () => {
    const remove = (id: string, body?: object) =>
      request(ctx.http)
        .delete(team(`/servers/${id}`))
        .set('Cookie', owner)
        .send(body);
    const hetzner = ctx.app.get(CloudProviders).get('hetzner');

    // A server added by its address has no machine to delete.
    const added = (
      await request(ctx.http)
        .post(team('/servers'))
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'box.example.test', user: 'ubuntu' })
        .expect(201)
    ).body.id as string;
    let res = await remove(added, { deleteMachine: true }).expect(400);
    expect(res.body.message).toBe(
      'deleteMachine is only for a server Zillsh created at a provider',
    );
    await remove(added, { deleteMachine: 'yes' }).expect(400);
    await remove(added).expect(204);

    // Its firewall at the fake, and a machine the fake doesn't have any more.
    const firewall = await hetzner.createFirewall(HETZNER, unique(), null);
    await sql(
      `UPDATE servers SET provider_id = '60009999', provider_firewall_id = $2 WHERE id = $1`,
      [serverId, firewall],
    );
    res = await remove(serverId, { deleteMachine: true }).expect(200);
    expect(res.body).toEqual({
      machineDeleted: true,
      machineId: '60009999',
      firewallId: firewall,
      error: null,
    });
    await get(`/servers/${serverId}`).expect(404);

    // A provider that refuses: the server goes all the same, and the answer says what is left.
    const second = (
      await create({ ...hetznerServer, name: 'web-2' }).expect(201)
    ).body.id as string;
    await sql(`UPDATE runs SET status = 'failed' WHERE server_id = $1`, [
      second,
    ]);
    await sql(
      `UPDATE servers SET provider_id = '60009998', provider_firewall_id = '2009998' WHERE id = $1`,
      [second],
    );
    await sql(
      `UPDATE team_integrations SET token = $1 WHERE kind = 'hetzner'`,
      [ctx.app.get(SecretBox).encrypt('a-revoked-token')],
    );
    res = await remove(second, { deleteMachine: true }).expect(200);
    expect(res.body).toEqual({
      machineDeleted: false,
      machineId: '60009998',
      firewallId: '2009998',
      error:
        "Hetzner didn't delete the machine 60009998 (Hetzner refused the token). Delete it, and its firewall 2009998, in Hetzner's console.",
    });
    await get(`/servers/${second}`).expect(404);

    // Without deleteMachine, nothing is asked of the provider, which would refuse.
    await put('hetzner', HETZNER).expect(200);
    const third = (
      await create({ ...hetznerServer, name: 'web-3' }).expect(201)
    ).body.id as string;
    await sql(`UPDATE runs SET status = 'failed' WHERE server_id = $1`, [
      third,
    ]);
    await sql(
      `UPDATE team_integrations SET token = $1 WHERE kind = 'hetzner'`,
      [ctx.app.get(SecretBox).encrypt('a-revoked-token')],
    );
    await remove(third).expect(204);
    await get(`/servers/${third}`).expect(404);

    // No servers created through it left: the integration can go.
    await request(ctx.http)
      .delete(team('/integrations/hetzner'))
      .set('Cookie', owner)
      .expect(204);
    await request(ctx.http)
      .delete(team('/integrations/digitalocean'))
      .set('Cookie', owner)
      .expect(204);
    await request(ctx.http)
      .delete(team('/integrations/digitalocean'))
      .set('Cookie', owner)
      .expect(404);
  });
});
