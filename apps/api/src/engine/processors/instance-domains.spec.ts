import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  createTestApp,
  resetDatabase,
  sessionCookie,
} from '../../../test/app.js';
import { SETUP_TOKEN } from '../../../test/test-env.js';
import { testServer as target } from '../../../test/testserver.js';
import { loadConfig } from '../../config/config.js';
import { databaseOptions } from '../../config/database.js';
import { CertificateProbe } from '../../modules/instances/certificate-probe.js';
import { DnsResolver } from '../../modules/instances/domain-check.js';
import { SecretBox } from '../../modules/secrets/secret-box.js';
import { ENGINE_QUEUE } from '../engine.module.js';
import { SERVER_BOOTSTRAP } from '../jobs.js';
import { SshExec } from '../ssh/ssh-exec.js';
import { EngineWorkersModule } from './engine-workers.module.js';

// An instance's domains on the compose test server, end to end (T-084): the
// API enqueues, this file's own workers process, and a fake certbot stands in
// for Let's Encrypt, which can't reach zill.test names. Start a fresh server:
//   docker compose -f compose.dev.yml up -d --wait testserver
// The first instance of Odoo 17.0 on a fresh test server takes about 10 minutes.
const MINUTE = 60_000;
const password = 'a long enough password';
const MAIN = 'domains.zill.test';
const ALLOWED = 'www.domains.test';
const REFUSED = 'shop.domains.test';
// T-104: the dev Cloudflare token and its zone, from the fakeapis service.
const TOKEN = process.env.ZILL_DEV_CLOUDFLARE_TOKEN as string;
const ZONE = process.env.ZILL_DEV_CLOUDFLARE_ZONE as string;
const PROXIED = `www.${ZONE}`;
const DAY = 24 * 60 * MINUTE;

/** The fake certbot of infra/ansible/tests, on the test server. */
const fakeCertbot = (...args: string[]) =>
  execFileSync('/workspace/infra/ansible/tests/fake-certbot.sh', args, {
    encoding: 'utf8',
  });

interface Domain {
  id: string;
  name: string;
  main: boolean;
  certificate: string;
  certificateExpiresAt: string | null;
  certificateError: string | null;
  certificateChallenge: string | null;
}

describe('instance domains on a server', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let workers: INestApplicationContext;
  let db: DataSource;
  let queue: Queue;
  let owner: string;
  let teamId: string;
  let serverId: string;
  let serverAddress: string;
  /** The instance the first test creates. */
  let id: string;

  const team = (path: string) => `/teams/${teamId}${path}`;
  const status = async (runId: string) =>
    (
      await db.query('SELECT status, log FROM runs WHERE id = $1', [runId])
    )[0] as { status: string; log: string };
  /** Waits for a run to end, and expects `success`. */
  const finished = async (runId: string, minutes: number) => {
    // performance.now(): a wall clock jumps when the machine wakes from sleep.
    const deadline = performance.now() + minutes * MINUTE;
    let row = await status(runId);
    while (
      ['queued', 'running'].includes(row.status) &&
      performance.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 1000));
      row = await status(runId);
    }
    expect(row.status, row.log.slice(-3000)).toBe('success');
    return row;
  };
  const domainsOf = async (instanceId: string) =>
    (
      await request(ctx.http)
        .get(team(`/instances/${instanceId}/domains`))
        .set('Cookie', owner)
        .expect(200)
    ).body as { domains: Domain[]; run: { id: string; status: string } };
  const named = (domains: Domain[], name: string) =>
    domains.find((d) => d.name === name) as Domain;

  beforeAll(async () => {
    await lookup('testserver').catch(() => {
      throw new Error(
        'The test server is not running: docker compose -f compose.dev.yml up -d --wait testserver',
      );
    });
    serverAddress = (await lookup('testserver', { family: 4 })).address;
    // A run that crashed may have left instances running: their ports would answer for ours.
    await new SshExec().run(target, [
      'sh',
      '-c',
      "sudo -n systemctl stop 'zill-odoo@*' 2>/dev/null; true",
    ]);
    ctx = await createTestApp();
    db = ctx.dataSource;
    queue = ctx.app.get<Queue>(getQueueToken(ENGINE_QUEUE));
    await resetDatabase(db);
    await queue.obliterate({ force: true });
    // The API app enqueues; this module, sharing its database and Redis, processes.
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
    // zill.test names resolve nowhere: Check DNS and the probe, in the api
    // and in the engine, find them on the test server.
    for (const dns of [ctx.app.get(DnsResolver), workers.get(DnsResolver)])
      vi.spyOn(dns, 'resolve').mockResolvedValue([serverAddress]);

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
      .send({
        baseDomain: 'zill.test',
        tls: 'letsencrypt',
        tlsEmail: 'ops@domains.test',
      })
      .expect(200);
    serverId = (
      await request(ctx.http)
        .post(team('/servers'))
        .set('Cookie', owner)
        .send({ name: 'Box', host: 'testserver', user: 'ubuntu' })
    ).body.id;
    // The test server trusts the compose key, not the one Zillsh generated.
    await db.query(
      `UPDATE servers SET private_key = $2, host_key = $3, status = 'ready' WHERE id = $1`,
      [
        serverId,
        workers.get(SecretBox).encrypt(target.privateKey),
        target.hostKey,
      ],
    );
    fakeCertbot('install', MAIN, ALLOWED, PROXIED);
  }, 2 * MINUTE);

  afterAll(async () => {
    vi.restoreAllMocks();
    fakeCertbot('uninstall');
    await workers?.close();
    await ctx?.app.close();
  });

  it(
    'issues a certificate per domain, records the failed one, and finds the main domain on its server',
    async () => {
      const [{ id: bootstrapRun }] = await db.query(
        `INSERT INTO runs (server_id, playbook, status) VALUES ($1, 'server_bootstrap', 'queued') RETURNING id`,
        [serverId],
      );
      await queue.add(
        SERVER_BOOTSTRAP,
        { serverId, runId: bootstrapRun },
        { jobId: bootstrapRun },
      );
      await finished(bootstrapRun, 15);

      // A creation on Let's Encrypt: the deploy gets the main domain's certificate.
      const created = (
        await request(ctx.http)
          .post(team('/instances'))
          .set('Cookie', owner)
          .send({ name: 'domains', odooVersion: '17.0', serverId })
          .expect(201)
      ).body as {
        instance: { id: string; hostname: string };
        update: { runId: string };
      };
      ({ id } = created.instance);
      expect(created.instance.hostname).toBe(MAIN);
      await finished(created.update.runId, 25);
      let { domains } = await domainsOf(id);
      expect(domains).toEqual([
        expect.objectContaining({
          name: MAIN,
          main: true,
          certificate: 'issued',
          certificateExpiresAt: expect.any(String),
          certificateError: null,
        }),
      ]);
      const mainExpiry = new Date(domains[0].certificateExpiresAt as string);
      // The fake issues for 90 days.
      expect(mainExpiry.getTime() - Date.now()).toBeGreaterThan(
        85 * 24 * 60 * MINUTE,
      );
      const instance = (
        await request(ctx.http)
          .get(team(`/instances/${id}`))
          .set('Cookie', owner)
          .expect(200)
      ).body as { url: string };
      expect(instance.url).toBe(`https://${MAIN}`);

      // Two domains, each with its domains run: one on the allow list, one not.
      for (const name of [ALLOWED, REFUSED]) {
        const added = await request(ctx.http)
          .post(team(`/instances/${id}/domains`))
          .set('Cookie', owner)
          .send({ name })
          .expect(201);
        await finished(added.body.runId, 5);
      }
      ({ domains } = await domainsOf(id));
      expect(domains.map((d) => [d.name, d.certificate])).toEqual([
        [MAIN, 'issued'],
        [ALLOWED, 'issued'],
        [REFUSED, 'failed'],
      ]);
      expect(named(domains, ALLOWED).certificateExpiresAt).toEqual(
        expect.any(String),
      );
      expect(named(domains, REFUSED).certificateError).toContain(
        `NXDOMAIN looking up A for ${REFUSED}`,
      );
      expect(named(domains, REFUSED).certificateExpiresAt).toBeNull();
      // A certificate that fails doesn't fail the run.
      const [applied] = await db.query(
        `SELECT message FROM activities WHERE kind = 'domains.applied' ORDER BY created_at DESC LIMIT 1`,
      );
      expect(applied.message).toBe(
        'Domains of domains applied, 1 certificate failed',
      );

      // Check DNS for the main domain, against the test server.
      const checked = await request(ctx.http)
        .post(team(`/instances/${id}/domains/${domains[0].id}/check`))
        .set('Cookie', owner)
        .expect(200);
      expect(checked.body.check).toEqual({
        result: 'points_here',
        addresses: [serverAddress],
        message: null,
        proxied: false,
        hint: null,
      });

      // The probe reads each issued certificate from the domain itself.
      const probe = workers.get(CertificateProbe);
      const read = vi.spyOn(probe, 'read');
      expect(await probe.probeAll()).toBe(2);
      expect(read.mock.calls.map(([name]) => name).sort()).toEqual(
        [ALLOWED, MAIN].sort(),
      );
      const served = await read.mock.results[0].value;
      ({ domains } = await domainsOf(id));
      expect(
        domains.find((d) => d.name === read.mock.calls[0][0])
          ?.certificateExpiresAt,
      ).toBe((served as Date).toISOString());
      // Nothing expires soon: no warning.
      expect(
        await db.query(
          `SELECT 1 FROM notifications WHERE kind = 'certificate_expiring'`,
        ),
      ).toEqual([]);

      // Renew certificate: a new one, so a later expiry.
      const allowedBefore = named(domains, ALLOWED);
      await new Promise((r) => setTimeout(r, 1100));
      const renewed = await request(ctx.http)
        .post(team(`/instances/${id}/domains/${allowedBefore.id}/renew`))
        .set('Cookie', owner)
        .expect(202);
      await finished(renewed.body.runId, 5);
      ({ domains } = await domainsOf(id));
      expect(
        new Date(
          named(domains, ALLOWED).certificateExpiresAt as string,
        ).getTime(),
      ).toBeGreaterThan(
        new Date(allowedBefore.certificateExpiresAt as string).getTime(),
      );
      expect(named(domains, ALLOWED).certificateChallenge).toBe('http');
    },
    45 * MINUTE,
  );

  it(
    "proves a domain in the token's zone through Cloudflare's DNS, and renews it daily, without the token showing",
    async () => {
      // The team's token, tested against the fake Cloudflare API.
      const added = await request(ctx.http)
        .put(team('/integrations/cloudflare'))
        .set('Cookie', owner)
        .send({ token: TOKEN })
        .expect(200);
      expect(added.body).toMatchObject({ testError: null, zones: [ZONE] });

      // The domains run lists the zones, and certbot proves it by DNS.
      const res = await request(ctx.http)
        .post(team(`/instances/${id}/domains`))
        .set('Cookie', owner)
        .send({ name: PROXIED })
        .expect(201);
      const run = await finished(res.body.runId, 5);
      expect(run.log).toContain(
        `Zillsh: proven through Cloudflare's DNS: ${PROXIED}.`,
      );
      expect(fakeCertbot('log').split('\n')).toContain(
        `issued ${PROXIED} by dns-cloudflare`,
      );
      let { domains } = await domainsOf(id);
      expect(named(domains, PROXIED)).toMatchObject({
        certificate: 'issued',
        certificateChallenge: 'cloudflare',
        certificateError: null,
      });
      // The others keep how they were proven.
      expect(named(domains, MAIN).certificateChallenge).toBe('http');

      // Fewer than 30 days left: the daily check renews it through Cloudflare.
      await db.query(
        `UPDATE instance_domains SET certificate_expires_at = $2 WHERE instance_id = $1 AND name = $3`,
        [id, new Date(Date.now() + 10 * DAY), PROXIED],
      );
      expect(await workers.get(CertificateProbe).queueRenewals()).toBe(1);
      const [{ domains_run_id: renewal }] = await db.query(
        'SELECT domains_run_id FROM instances WHERE id = $1',
        [id],
      );
      await finished(renewal, 5);
      expect(fakeCertbot('log').split('\n')).toContain(
        `renewed ${PROXIED} by dns-cloudflare`,
      );
      ({ domains } = await domainsOf(id));
      expect(named(domains, PROXIED)).toMatchObject({
        certificate: 'issued',
        certificateChallenge: 'cloudflare',
        certificateError: null,
      });
      expect(
        new Date(
          named(domains, PROXIED).certificateExpiresAt as string,
        ).getTime() - Date.now(),
      ).toBeGreaterThan(85 * DAY);

      // The token is in no run's stored output, log or result.
      expect(
        await db.query(
          `SELECT id FROM runs WHERE log LIKE $1 OR result::text LIKE $1`,
          [`%${TOKEN}%`],
        ),
      ).toEqual([]);
    },
    10 * MINUTE,
  );
});
