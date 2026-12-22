import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { APP_DIR, readBuildInfo } from '../src/modules/about/about.service.js';
import {
  NO_UPDATER,
  ON_KUBERNETES,
  UpdateService,
  WAITING,
} from '../src/modules/about/update.service.js';
import { createTestApp, resetDatabase, sessionCookie } from './app.js';
import { ADVERTISEMENT_TYPE, advertisementOf } from './info-refs.js';
import { SETUP_TOKEN } from './test-env.js';

const password = 'a long enough password';

// The API against a git server of its own on a free local port, whose tags
// the test sets, and a temporary folder as the host updater's. The test plays
// the updater: it takes request.json and writes status.json.
describe('GET and POST /about/update', { timeout: 60_000 }, () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let updates: UpdateService;
  let git: Server;
  let port: number;
  let tags: string[] = [];
  let failing = false;
  const asked: {
    method?: string;
    url?: string;
    headers: IncomingHttpHeaders;
    body: string;
  }[] = [];
  let dir: string;
  let running: string; // the API's version, X.Y.Z
  let newer: string; // a release newer than it, but not the newest
  let newest: string;
  let owner: string; // cookies
  let ownerId: string;
  let admin: string;
  let developer: string;

  const get = (cookie: string) =>
    request(ctx.http).get('/about/update').set('Cookie', cookie).expect(200);
  const post = (cookie: string, body: object) =>
    request(ctx.http).post('/about/update').set('Cookie', cookie).send(body);
  const updaterStatus = (status: object) =>
    writeFile(join(dir, 'status.json'), `${JSON.stringify(status)}\n`);

  beforeAll(async () => {
    git = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        asked.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body,
        });
        if (failing) return res.writeHead(503).end();
        if (req.url !== '/zillsh.git/info/refs?service=git-upload-pack')
          return res.writeHead(404).end();
        res
          .writeHead(200, { 'Content-Type': ADVERTISEMENT_TYPE })
          .end(advertisementOf(tags));
      });
    });
    await new Promise<void>((resolve) =>
      git.listen(0, '127.0.0.1', () => resolve()),
    );
    port = (git.address() as AddressInfo).port;
    dir = await mkdtemp(join(tmpdir(), 'zillsh-update-'));
    vi.stubEnv('ZILL_UPDATE_DIR', dir);
    vi.stubEnv(
      'ZILL_REPO_URL',
      `http://zillsh:s3cret@127.0.0.1:${port}/zillsh.git`,
    );

    running = (await readBuildInfo(APP_DIR)).version;
    const [major, minor] = running.split('.').map(Number);
    newer = `v${major}.${minor + 1}.0`;
    newest = `v${major + 1}.0.0`;
    tags = [`v${running}`, newest, `${newest}^{}`, newer, 'nightly'];

    ctx = await createTestApp();
    await resetDatabase(ctx.dataSource);
    updates = ctx.app.get(UpdateService);
    const setup = await request(ctx.http).post('/setup').send({
      name: 'Owner',
      email: 'owner@example.test',
      password,
      token: SETUP_TOKEN,
    });
    owner = sessionCookie(setup);
    ownerId = setup.body.id;
    const team = (
      await request(ctx.http)
        .post('/teams')
        .set('Cookie', owner)
        .send({ name: 'Acme' })
        .expect(201)
    ).body.id;
    const join_ = async (role: string, email: string) => {
      const token = (
        await request(ctx.http)
          .post(`/teams/${team}/invites`)
          .set('Cookie', owner)
          .send({ role })
          .expect(201)
      ).body.token;
      return sessionCookie(
        await request(ctx.http)
          .post(`/invites/${token}/accept`)
          .send({ name: role, email, password })
          .expect(200),
      );
    };
    admin = await join_('admin', 'admin@example.test');
    developer = await join_('developer', 'developer@example.test');
  });

  afterAll(async () => {
    await ctx?.app.close();
    git?.closeAllConnections();
    git?.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('needs a session', async () => {
    await request(ctx.http).get('/about/update').expect(401);
    await request(ctx.http)
      .post('/about/update')
      .send({ version: newest })
      .expect(401);
  });

  it('knows only the running version and the install before the first check, which waits a minute after the start', async () => {
    expect(asked).toEqual([]);
    expect((await get(owner)).body).toEqual({
      version: running,
      latest: null,
      checkedAt: null,
      updateAvailable: null,
      updatable: true,
      mayUpdate: true,
      status: null,
    });
    const { body } = await post(owner, { version: newest }).expect(400);
    expect(body.message).toBe(
      "No release is known yet: the update check hasn't found one",
    );
    expect(await readdir(dir)).toEqual([]);
  });

  it('checks with a plain GET of info/refs that says nothing about the install, and keeps the newest release by SemVer', async () => {
    await updates.check();
    expect(asked).toHaveLength(1);
    const [{ method, url, headers, body }] = asked;
    expect({ method, url, body }).toEqual({
      method: 'GET',
      url: '/zillsh.git/info/refs?service=git-upload-pack',
      body: '',
    });
    expect(headers['user-agent']).toBe('git/2.0');
    // The URL's own credentials, as git sends them, and nothing else of Zillsh's.
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from('zillsh:s3cret').toString('base64')}`,
    );
    expect(headers.cookie).toBeUndefined();
    const sent = JSON.stringify(headers);
    for (const fact of [running, ownerId, 'localhost', 'Zillsh', 'zill'])
      expect(sent).not.toContain(fact);

    const { body: state } = await get(owner);
    expect(state).toMatchObject({
      version: running,
      latest: newest,
      updateAvailable: true,
      updatable: true,
      mayUpdate: true,
      status: null,
    });
    expect(Date.now() - Date.parse(state.checkedAt)).toBeLessThan(60_000);
  });

  it('shows the newest release to owners and admins, and lets only the first account press Update', async () => {
    expect((await get(admin)).body).toMatchObject({
      latest: newest,
      updateAvailable: true,
      mayUpdate: false,
    });
    expect((await get(developer)).body).toEqual({
      version: running,
      latest: null,
      checkedAt: null,
      updateAvailable: null,
      updatable: true,
      mayUpdate: false,
      status: null,
    });
    for (const cookie of [admin, developer]) {
      const { body } = await post(cookie, { version: newest }).expect(403);
      expect(body.message).toBe(
        'Only the first account, the one setup made, may update Zillsh',
      );
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it('is 400 for a version that is not the newest release, or not a release at all, and for anything else in the body', async () => {
    const { body } = await post(owner, { version: newer }).expect(400);
    expect(body.message).toBe(`${newer} is not the newest release, ${newest}`);
    for (const version of [
      newest.slice(1),
      `${newest}-rc.1`,
      'latest',
      '',
      7,
      `${newest}; rm -rf /`,
    ])
      await post(owner, { version }).expect(400);
    await post(owner, {}).expect(400);
    await post(owner, { version: newest, from: 'v0.0.1' }).expect(400);
    await request(ctx.http)
      .post('/about/update')
      .set('Cookie', owner)
      .set('Content-Type', 'text/plain')
      .send(`{"version":"${newest}"}`)
      .expect(415);
    expect(await readdir(dir)).toEqual([]);
  });

  it("writes request.json for the updater with exactly the contract's fields, then refuses a second while it waits", async () => {
    const { body } = await post(owner, { version: newest }).expect(202);
    expect(body).toEqual({
      version: newest,
      requestedBy: ownerId,
      requestedAt: expect.stringMatching(
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/,
      ),
    });
    expect(await readdir(dir)).toEqual(['request.json']);
    const written = await readFile(join(dir, 'request.json'), 'utf8');
    expect(Object.keys(JSON.parse(written))).toEqual([
      'version',
      'requestedBy',
      'requestedAt',
    ]);
    expect(JSON.parse(written)).toEqual(body);

    const again = await post(owner, { version: newest }).expect(409);
    expect(again.body.message).toBe(WAITING);
    expect(await readFile(join(dir, 'request.json'), 'utf8')).toBe(written);
  });

  it("reports the updater's status.json as it is, to whom sees the release, and refuses while it runs", async () => {
    // The updater takes the request, then says it runs. It started a minute
    // ago: a fixed date would pass UPDATE_STALE_MS (3 h) and stop refusing.
    await rm(join(dir, 'request.json'));
    const updaterTime = (ms: number) =>
      new Date(Date.now() + ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const status = {
      state: 'running',
      version: newest,
      from: `v${running}`,
      startedAt: updaterTime(-60_000),
      finishedAt: null,
      message: `Updating from v${running} to ${newest}.`,
    };
    await updaterStatus(status);
    expect((await get(owner)).body.status).toEqual(status);
    expect((await get(admin)).body.status).toEqual(status);
    expect((await get(developer)).body.status).toBeNull();
    const { body } = await post(owner, { version: newest }).expect(409);
    expect(body.message).toBe(
      `An update to ${newest} is running: wait for it to end`,
    );
    expect(await readdir(dir)).toEqual(['status.json']);

    // It ended: the status stays, and no longer stands in the way.
    const failed = {
      ...status,
      state: 'failed',
      finishedAt: updaterTime(0),
      message: `The update to ${newest} failed before anything changed: v${running} still runs. The details are in /var/log/zillsh-install.log.`,
    };
    await updaterStatus(failed);
    expect((await get(owner)).body.status).toEqual(failed);
    await post(owner, { version: newest }).expect(202);
    await rm(join(dir, 'request.json'));
  });

  it('logs a failed check once, without the credentials, and keeps the last result', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    failing = true;
    await updates.check();
    failing = false;
    expect(warn).toHaveBeenCalledTimes(1);
    const [message] = warn.mock.calls[0];
    expect(message).toBe(
      `Could not check http://127.0.0.1:${port}/zillsh.git for a newer release of Zillsh: the git server answered 503. The last result stays.`,
    );
    expect(message).not.toContain('s3cret');
    warn.mockRestore();
    expect((await get(owner)).body).toMatchObject({
      latest: newest,
      updateAvailable: true,
    });
  });

  it('says no update is available when the newest release is the running one, and refuses it', async () => {
    tags = [`v${running}`, 'v0.0.1'];
    await updates.check();
    expect((await get(owner)).body).toMatchObject({
      latest: `v${running}`,
      updateAvailable: false,
    });
    const { body } = await post(owner, { version: `v${running}` }).expect(400);
    expect(body.message).toBe(
      `v${running} is not newer than v${running}, which runs here`,
    );
    // A repository without a release yet.
    tags = [];
    await updates.check();
    expect((await get(owner)).body).toMatchObject({
      latest: null,
      updateAvailable: false,
    });
    expect((await get(owner)).body.checkedAt).not.toBeNull();
  });

  it("is 409, clearly, when this install can't update: its updater's folder is gone", async () => {
    tags = [`v${running}`, newest];
    await updates.check();
    await rm(dir, { recursive: true });
    expect((await get(owner)).body).toMatchObject({
      latest: newest,
      updateAvailable: true,
      updatable: false,
      mayUpdate: true,
      status: null,
    });
    const { body } = await post(owner, { version: newest }).expect(409);
    expect(body.message).toBe(NO_UPDATER);
    await post(admin, { version: newest }).expect(403);
  });
});

// Decision 0016: helm upgrade updates Zillsh there. The updater's folder is one
// the API could write to, with a status, to show that neither counts.
describe('about and its update on Kubernetes', { timeout: 60_000 }, () => {
  it('checks for a release as elsewhere, but refuses to update, whatever ZILL_UPDATE_DIR says', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zillsh-update-'));
    await writeFile(join(dir, 'status.json'), '{"state":"failed"}');
    vi.stubEnv('ZILL_MODE', 'kubernetes');
    vi.stubEnv('ZILL_UPDATE_DIR', dir);
    vi.stubEnv('ZILL_REPO_URL', 'https://git.example.test/zillsh.git');
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(advertisementOf(['v999.0.0']), {
          headers: { 'Content-Type': ADVERTISEMENT_TYPE },
        }),
    );
    const ctx = await createTestApp();
    try {
      await resetDatabase(ctx.dataSource);
      const owner = sessionCookie(
        await request(ctx.http).post('/setup').send({
          name: 'Owner',
          email: 'owner@example.test',
          password,
          token: SETUP_TOKEN,
        }),
      );
      await ctx.app.get(UpdateService).check();
      const about = await request(ctx.http)
        .get('/about')
        .set('Cookie', owner)
        .expect(200);
      expect(about.body.mode).toBe('kubernetes');
      const state = await request(ctx.http)
        .get('/about/update')
        .set('Cookie', owner)
        .expect(200);
      expect(state.body).toMatchObject({
        latest: 'v999.0.0',
        updateAvailable: true,
        updatable: false,
        mayUpdate: true,
        status: null,
      });
      const refused = await request(ctx.http)
        .post('/about/update')
        .set('Cookie', owner)
        .send({ version: 'v999.0.0' })
        .expect(409);
      expect(refused.body.message).toBe(ON_KUBERNETES);
      expect(await readdir(dir)).toEqual(['status.json']);
    } finally {
      await ctx.app.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
