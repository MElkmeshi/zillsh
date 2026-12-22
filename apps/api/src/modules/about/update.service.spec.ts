import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import { createTestApp, resetDatabase } from '../../../test/app.js';
import {
  ADVERTISEMENT_TYPE,
  advertisementOf,
} from '../../../test/info-refs.js';
import type { Membership } from '../teams/entities.js';
import {
  CHECK_EVERY_MS,
  FIRST_CHECK_MS,
  NO_UPDATER,
  ON_KUBERNETES,
  refusal,
  type RequestFacts,
  stale,
  statusOf,
  UpdateService,
  WAITING,
  writeRequest,
} from './update.service.js';

// What T-099's updater wrote in its installer test (case 22), one line each.
const STATUS_LINES = [
  '{"state":"running","version":"v0.12.0","from":"v0.10.0","startedAt":"2026-12-14T17:52:21Z","finishedAt":null,"message":"Checking v0.12.0."}',
  '{"state":"failed","version":null,"from":"v0.10.0","startedAt":"2026-12-14T17:51:43Z","finishedAt":"2026-12-14T17:51:43Z","message":"The request names no version of the form vX.Y.Z. Nothing was changed."}',
  '{"state":"succeeded","version":"v0.12.0","from":"v0.10.0","startedAt":"2026-12-14T17:52:21Z","finishedAt":"2026-12-14T17:54:03Z","message":"Updated from v0.10.0 to v0.12.0. Zillsh\'s database as it was is in /var/lib/zillsh/backups/zillsh-v0.10.0-20261214T175221Z.dump."}',
];

describe("Zillsh's update", () => {
  describe('the check', () => {
    // Neither is used by the check.
    const service = () =>
      new UpdateService({} as DataSource, {} as Repository<Membership>);
    let fetched: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      vi.useFakeTimers();
      fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(advertisementOf(['v0.1.0', 'v0.2.0']), {
            headers: { 'Content-Type': ADVERTISEMENT_TYPE },
          }),
      );
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    it('runs a minute after the start, then once a day, until the API stops', async () => {
      vi.stubEnv('ZILL_REPO_URL', 'https://git.example.test/zillsh.git');
      const updates = service();
      updates.onApplicationBootstrap();
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS - 1);
      expect(fetched).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(fetched).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1);
      expect(fetched).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetched).toHaveBeenCalledTimes(2);
      updates.onModuleDestroy();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(2 * CHECK_EVERY_MS);
      expect(fetched).toHaveBeenCalledTimes(2);
    });

    it('is off with ZILL_UPDATE_CHECK=off, without ZILL_REPO_URL, or for a URL that is not http(s)', async () => {
      for (const env of [
        {
          ZILL_UPDATE_CHECK: 'off',
          ZILL_REPO_URL: 'https://git.example.test/zillsh.git',
        },
        { ZILL_REPO_URL: '' },
        { ZILL_REPO_URL: '/srv/zillsh.git' },
        { ZILL_REPO_URL: 'git@github.com:herawais/zillsh.git' },
      ]) {
        vi.unstubAllEnvs();
        for (const [name, value] of Object.entries(env))
          vi.stubEnv(name, value);
        const updates = service();
        updates.onApplicationBootstrap();
        expect(vi.getTimerCount()).toBe(0);
        await updates.check();
      }
      expect(fetched).not.toHaveBeenCalled();
    });
  });

  describe('refusal', () => {
    const ok: RequestFacts = {
      first: true,
      kubernetes: false,
      updatable: true,
      status: null,
      waiting: false,
      latest: 'v0.12.0',
      running: 'v0.11.0',
      version: 'v0.12.0',
      // 30 minutes after the running status's start
      now: new Date('2026-12-14T18:22:21Z'),
    };
    const finished = statusOf(JSON.parse(STATUS_LINES[2]));
    const running = statusOf(JSON.parse(STATUS_LINES[0]));
    const refused = (facts: Partial<RequestFacts>) =>
      refusal({ ...ok, ...facts });

    it('lets the first account ask for the newest release, newer than the running one, after an update ended', () => {
      expect(refused({})).toBeNull();
      expect(refused({ status: finished })).toBeNull();
    });

    it('is 403 for anyone but the first account, before anything else is told', () => {
      const error = refused({
        first: false,
        updatable: false,
        status: running,
        waiting: true,
        latest: null,
      });
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error?.message).toBe(
        'Only the first account, the one setup made, may update Zillsh',
      );
    });

    it('is 409, clearly, when this install has no updater', () => {
      const error = refused({
        updatable: false,
        status: running,
        latest: null,
      });
      expect(error).toBeInstanceOf(ConflictException);
      expect(error?.message).toBe(NO_UPDATER);
    });

    it('is 409 on Kubernetes, where helm upgrade updates it, whatever else holds', () => {
      const error = refused({ kubernetes: true });
      expect(error).toBeInstanceOf(ConflictException);
      expect(error?.message).toBe(ON_KUBERNETES);
      expect(refused({ kubernetes: true, first: false })).toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('is 409 while status.json says running, or a request.json waits', () => {
      const busy = refused({ status: running });
      expect(busy).toBeInstanceOf(ConflictException);
      expect(busy?.message).toBe(
        'An update to v0.12.0 is running: wait for it to end',
      );
      const waiting = refused({ waiting: true });
      expect(waiting).toBeInstanceOf(ConflictException);
      expect(waiting?.message).toBe(WAITING);
    });

    it('lets a running status block no longer than the updater may run: systemd stops it after 2 h', () => {
      const later = (hours: number) =>
        new Date(Date.parse('2026-12-14T17:52:21Z') + hours * 3_600_000);
      expect(refused({ status: running, now: later(2.9) })).toBeInstanceOf(
        ConflictException,
      );
      expect(refused({ status: running, now: later(3.1) })).toBeNull();
      expect(stale(null, later(0))).toBe(true);
      expect(stale('not a time', later(0))).toBe(true);
    });

    it('is 400 unless the version is the newest known release, and newer than the running one', () => {
      const bad = (facts: Partial<RequestFacts>, message: string) => {
        const error = refused(facts);
        expect(error).toBeInstanceOf(BadRequestException);
        expect(error?.message).toBe(message);
      };
      bad(
        { latest: null },
        "No release is known yet: the update check hasn't found one",
      );
      bad({ version: 'v0.11.5' }, 'v0.11.5 is not the newest release, v0.12.0');
      bad({ version: 'v0.13.0' }, 'v0.13.0 is not the newest release, v0.12.0');
      bad(
        { latest: 'v0.11.0', version: 'v0.11.0' },
        'v0.11.0 is not newer than v0.11.0, which runs here',
      );
      bad(
        { latest: 'v0.10.0', version: 'v0.10.0' },
        'v0.10.0 is not newer than v0.11.0, which runs here',
      );
    });
  });

  describe('statusOf', () => {
    it("takes the updater's status.json as it is", () => {
      for (const line of STATUS_LINES)
        expect(statusOf(JSON.parse(line))).toEqual(JSON.parse(line));
    });

    it("keeps its six fields only, null where one isn't text, and refuses what isn't the updater's", () => {
      expect(
        statusOf({ state: 'failed', version: 7, message: 'x', extra: true }),
      ).toEqual({
        state: 'failed',
        version: null,
        from: null,
        startedAt: null,
        finishedAt: null,
        message: 'x',
      });
      for (const json of [null, 'running', [], {}, { state: 'done' }])
        expect(statusOf(json)).toBeNull();
    });
  });

  describe('writeRequest', () => {
    let dir: string;
    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'update-'));
    });
    afterEach(() => rm(dir, { recursive: true }));

    const request = {
      version: 'v0.12.0',
      requestedBy: '6f0c3a52-1d6e-4c39-9d1e-2b7f5a9c0e11',
      requestedAt: '2026-12-14T18:00:00.000Z',
    };

    it("writes request.json whole, with exactly the contract's fields, and leaves no temp file", async () => {
      await writeRequest(dir, { ...request, extra: 'x' } as typeof request);
      expect(await readdir(dir)).toEqual(['request.json']);
      const text = await readFile(join(dir, 'request.json'), 'utf8');
      expect(text).toBe(
        '{"version":"v0.12.0","requestedBy":"6f0c3a52-1d6e-4c39-9d1e-2b7f5a9c0e11","requestedAt":"2026-12-14T18:00:00.000Z"}\n',
      );
    });

    it('never replaces a waiting request: 409, and the first one stays', async () => {
      await writeRequest(dir, request);
      await expect(
        writeRequest(dir, { ...request, version: 'v0.13.0' }),
      ).rejects.toThrow(new ConflictException(WAITING));
      expect(await readdir(dir)).toEqual(['request.json']);
      expect(
        JSON.parse(await readFile(join(dir, 'request.json'), 'utf8')).version,
      ).toBe('v0.12.0');
    });
  });

  describe('the first account', { timeout: 60_000 }, () => {
    let ctx: Awaited<ReturnType<typeof createTestApp>>;
    let updates: UpdateService;
    const user = async (email: string, createdMinutesAgo: number) =>
      (
        (await ctx.dataSource.query(
          `INSERT INTO users (email, name, password_hash, created_at)
           VALUES ($1, $1, 'x', now() - $2 * interval '1 minute') RETURNING id`,
          [email, createdMinutesAgo],
        )) as { id: string }[]
      )[0].id;

    beforeAll(async () => {
      ctx = await createTestApp();
      await resetDatabase(ctx.dataSource);
      updates = ctx.app.get(UpdateService);
    });
    afterAll(() => ctx.app.close());

    it('is the oldest account still there, whatever order the rows went in', async () => {
      const later = await user('later@example.test', 10);
      const first = await user('first@example.test', 60);
      const latest = await user('latest@example.test', 1);
      expect(await updates.isFirstAccount(first)).toBe(true);
      expect(await updates.isFirstAccount(later)).toBe(false);
      expect(await updates.isFirstAccount(latest)).toBe(false);
      await ctx.dataSource.query('DELETE FROM users WHERE id = $1', [first]);
      expect(await updates.isFirstAccount(later)).toBe(true);
      expect(await updates.isFirstAccount(first)).toBe(false);
    });
  });
});
