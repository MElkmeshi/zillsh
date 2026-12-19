import request from 'supertest';
import {
  createTestApp,
  defaultStorage,
  resetDatabase,
  sessionCookie,
} from './app.js';
import { SETUP_TOKEN } from './test-env.js';

// T-121: an instance's updates, backups and restores in one list. Workers
// are off in tests (test-env.ts), so queued runs stay queued.
const password = 'a long enough password';

interface Item {
  kind: string;
  id: string;
  runId: string | null;
  serverId: string | null;
  status: string;
  actor: { id: string; name: string } | null;
  update: { id: string; trigger: string } | null;
  backup: { id: string; kind: string; storageName: string } | null;
  restoredBackup: { id: string; name: string; storageName: string } | null;
}

describe("an instance's History", () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let owner: string;
  let developer: string;
  let ownerId: string;
  let teamId: string;
  let otherTeamId: string;
  let serverId: string;
  let shop: string;
  let other: string;
  // shop's history, oldest first: its creation, a backup, two restores (its
  // own backup, then other's) and an Update now.
  const ids: Record<'created' | 'backup' | 'restore' | 'copy' | 'now', string> =
    { created: '', backup: '', restore: '', copy: '', now: '' };
  let backupOfOther: string;

  const team = (path: string) => `/teams/${teamId}${path}`;
  const history = (query = '', cookie = owner, instance = shop) =>
    request(ctx.http)
      .get(team(`/instances/${instance}/history${query}`))
      .set('Cookie', cookie);
  const listed = async (query = '') => {
    const res = await history(query).expect(200);
    return {
      ids: (res.body as Item[]).map((i) => i.id),
      total: Number(res.headers['x-total-count']),
    };
  };
  const finishedBackup = async (instance: string) => {
    const { body } = await request(ctx.http)
      .post(team(`/instances/${instance}/backups`))
      .set('Cookie', owner)
      .expect(202);
    await ctx.dataSource.query(
      `WITH b AS (UPDATE backups SET status = 'success' WHERE id = $1 RETURNING run_id)
       UPDATE runs SET status = 'success', started_at = now(), finished_at = now()
       FROM b WHERE runs.id = b.run_id`,
      [body.id],
    );
    return body as { id: string; runId: string };
  };
  const restore = async (backupId: string) =>
    (
      await request(ctx.http)
        .post(team(`/backups/${backupId}/restore`))
        .set('Cookie', owner)
        .send({ instanceId: shop, confirm: 'shop.zill.test' })
        .expect(202)
    ).body.runId as string;

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.dataSource);
    const setup = await request(ctx.http).post('/setup').send({
      name: 'Owner',
      email: 'owner@example.test',
      password,
      token: SETUP_TOKEN,
    });
    owner = sessionCookie(setup);
    ownerId = (await request(ctx.http).get('/auth/me').set('Cookie', owner))
      .body.id;
    const newTeam = async (name: string) =>
      (
        await request(ctx.http)
          .post('/teams')
          .set('Cookie', owner)
          .send({ name })
      ).body.id as string;
    teamId = await newTeam('Acme');
    otherTeamId = await newTeam('Other');
    await request(ctx.http)
      .patch(team(''))
      .set('Cookie', owner)
      .send({ baseDomain: 'zill.test' });
    const { token } = (
      await request(ctx.http)
        .post(team('/invites'))
        .set('Cookie', owner)
        .send({ role: 'developer' })
    ).body;
    developer = sessionCookie(
      await request(ctx.http)
        .post(`/invites/${token}/accept`)
        .send({ name: 'Dev', email: 'dev@example.test', password }),
    );
    serverId = (
      await request(ctx.http)
        .post(team('/servers'))
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'testserver', user: 'ubuntu' })
    ).body.id;
    await ctx.dataSource.query(
      `UPDATE servers SET status = 'ready' WHERE id = $1`,
      [serverId],
    );
    await defaultStorage(ctx.dataSource, teamId);
    const newInstance = async (name: string) =>
      (
        await request(ctx.http)
          .post(team('/instances'))
          .set('Cookie', owner)
          .send({ name, odooVersion: '17.0', serverId })
          .expect(201)
      ).body as { instance: { id: string }; update: { id: string } };
    const created = await newInstance('shop');
    shop = created.instance.id;
    ids.created = created.update.id;
    other = (await newInstance('other')).instance.id;
    // As if their creation succeeded.
    await ctx.dataSource.query(`UPDATE runs SET status = 'success'`);
    await ctx.dataSource.query(
      `UPDATE instances i SET status = 'running', current_update_id =
         (SELECT id FROM updates WHERE instance_id = i.id)`,
    );

    ids.backup = (await finishedBackup(shop)).id;
    backupOfOther = (await finishedBackup(other)).id;
    await restore(ids.backup);
    await restore(backupOfOther);
    const restores = (await ctx.dataSource.query(
      `SELECT id, backup_id FROM restores WHERE instance_id = $1`,
      [shop],
    )) as { id: string; backup_id: string }[];
    ids.restore = restores.find((r) => r.backup_id === ids.backup)!.id;
    ids.copy = restores.find((r) => r.backup_id === backupOfOther)!.id;
    ids.now = (
      await request(ctx.http)
        .post(team(`/instances/${shop}/updates`))
        .set('Cookie', owner)
        .send({})
        .expect(202)
    ).body.update.id;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists updates, backups and restores newest first, each with its run and what it was', async () => {
    const res = await history('', developer).expect(200);
    expect(res.headers['x-total-count']).toBe('5');
    const items = res.body as Item[];
    expect(items.map((i) => [i.kind, i.id])).toEqual([
      ['update', ids.now],
      ['restore', ids.copy],
      ['restore', ids.restore],
      ['backup', ids.backup],
      ['update', ids.created],
    ]);
    const actor = { id: ownerId, name: 'Owner' };
    for (const item of items)
      expect(item).toMatchObject({
        serverId,
        runId: expect.any(String),
        actor,
      });
    const [now, copy, restored, backup, created] = items;
    expect(now).toMatchObject({
      status: 'queued',
      update: { id: ids.now, trigger: 'manual', runId: now.runId },
      backup: null,
      restoredBackup: null,
    });
    expect(created).toMatchObject({
      status: 'success',
      update: { id: ids.created, trigger: 'create', database: 'create' },
    });
    expect(backup).toMatchObject({
      status: 'success',
      startedAt: expect.any(String),
      finishedAt: expect.any(String),
      update: null,
      backup: {
        id: ids.backup,
        kind: 'manual',
        storageName: 'Backups',
        runId: backup.runId,
      },
      restoredBackup: null,
    });
    // A restore names the backup it restored: its id, time, storage and instance.
    expect(restored).toMatchObject({
      status: 'queued',
      startedAt: null,
      update: null,
      backup: null,
      restoredBackup: {
        id: ids.backup,
        name: 'shop',
        storageName: 'Backups',
        createdAt: expect.any(String),
      },
    });
    expect(copy.restoredBackup).toMatchObject({
      id: backupOfOther,
      name: 'other',
    });
    // Its run is the one Restore queued, and its log is the run's.
    const [run] = await ctx.dataSource.query(
      `SELECT playbook FROM runs WHERE id = $1`,
      [restored.runId],
    );
    expect(run.playbook).toBe('instance_restore');
    await request(ctx.http)
      .get(team(`/servers/${serverId}/runs/${restored.runId}`))
      .set('Cookie', developer)
      .expect(200);

    // other's backup is in other's history, not the restore into shop.
    const ofOther = (await history('', owner, other).expect(200))
      .body as Item[];
    expect(ofOther.map((i) => i.kind)).toEqual(['backup', 'update']);
  });

  it('filters by kind and status, and searches, on the server', async () => {
    expect(await listed('?kind=update')).toEqual({
      ids: [ids.now, ids.created],
      total: 2,
    });
    expect(await listed('?kind=backup')).toEqual({
      ids: [ids.backup],
      total: 1,
    });
    expect(await listed('?kind=restore')).toEqual({
      ids: [ids.copy, ids.restore],
      total: 2,
    });
    expect(await listed('?status=queued')).toEqual({
      ids: [ids.now, ids.copy, ids.restore],
      total: 3,
    });
    expect(await listed('?status=success&kind=backup')).toEqual({
      ids: [ids.backup],
      total: 1,
    });
    // q: a backup's storage, a restore's backup (storage, instance), an update's repositories.
    expect(await listed('?q=backups')).toEqual({
      ids: [ids.copy, ids.restore, ids.backup],
      total: 3,
    });
    expect(await listed('?q=OTHER')).toEqual({ ids: [ids.copy], total: 1 });
    await ctx.dataSource.query(
      `UPDATE updates SET repositories = $2 WHERE id = $1`,
      [
        ids.created,
        JSON.stringify([
          {
            id: 'r4n8q2xd',
            name: 'acme/addons',
            branch: 'main',
            commit: 'abc1234',
            commitMessage: 'Add the sale report',
          },
        ]),
      ],
    );
    expect(await listed('?q=sale%20report')).toEqual({
      ids: [ids.created],
      total: 1,
    });
    expect(await listed('?q=100%25')).toEqual({ ids: [], total: 0 });
    await history('?kind=settings').expect(400);
    await history('?status=done').expect(400);
  });

  it('pages in the database, with the count of every match', async () => {
    expect(await listed('?limit=2')).toEqual({
      ids: [ids.now, ids.copy],
      total: 5,
    });
    expect(await listed('?limit=2&offset=2')).toEqual({
      ids: [ids.restore, ids.backup],
      total: 5,
    });
    expect(await listed('?limit=2&offset=4')).toEqual({
      ids: [ids.created],
      total: 5,
    });
    expect(await listed('?offset=5')).toEqual({ ids: [], total: 5 });
    expect(await listed('?kind=restore&limit=1&offset=1')).toEqual({
      ids: [ids.restore],
      total: 2,
    });
    await history('?limit=101').expect(400);
  });

  it('keeps a restore whose backup was deleted, without its backup', async () => {
    await ctx.dataSource.query(`DELETE FROM backups WHERE id = $1`, [
      ids.backup,
    ]);
    const items = (await history().expect(200)).body as Item[];
    expect(items.map((i) => i.id)).toEqual([
      ids.now,
      ids.copy,
      ids.restore,
      ids.created,
    ]);
    expect(items[2]).toMatchObject({
      kind: 'restore',
      runId: expect.any(String),
      restoredBackup: null,
    });
  });

  it("answers 404 for another team's instance or an unknown one", async () => {
    // The owner belongs to both teams: the path's team decides.
    await request(ctx.http)
      .get(`/teams/${otherTeamId}/instances/${shop}/history`)
      .set('Cookie', owner)
      .expect(404);
    await history('', owner, 'zzzzzzzz').expect(404);
    await history('', owner, 'not-an-id').expect(404);
  });

  it('goes with its instance', async () => {
    await ctx.dataSource.query(`DELETE FROM instances WHERE id = $1`, [shop]);
    expect(
      await ctx.dataSource.query(
        `SELECT count(*)::int AS n FROM restores WHERE instance_id = $1`,
        [shop],
      ),
    ).toEqual([{ n: 0 }]);
  });
});
