import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { lookup } from 'node:dns/promises';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  createTestApp,
  resetDatabase,
  sessionCookie,
} from '../../../test/app.js';
import { SETUP_TOKEN } from '../../../test/test-env.js';
import { loadConfig } from '../../config/config.js';
import { databaseOptions } from '../../config/database.js';
import type { ProviderKind } from '../../modules/integrations/cloud-provider.js';
import { CloudProviders } from '../../modules/integrations/cloud-providers.js';
import { ENGINE_QUEUE } from '../engine.module.js';
import { EngineWorkersModule } from './engine-workers.module.js';

// Creating a server at each provider for real, as the dashboard does it: the
// fake Hetzner and DigitalOcean APIs (fakeapis) create cloudserver, whose
// stand-in for cloud-init applies the user data, then the bootstrap runs on
// it, then the server is removed with its machine. Start cloudserver first:
//   docker compose -f compose.dev.yml up -d --wait cloudserver
// Without it, this file is skipped. One machine exists at a time, and what a
// bootstrap installs stays in the container: for a fresh machine per
// provider, run one at a time (-t hetzner, -t digitalocean) with
//   docker compose -f compose.dev.yml up -d --wait --force-recreate cloudserver
// in between.
const MINUTE = 60_000;
const env = process.env as Record<string, string>;
const TOKENS: Record<ProviderKind, string> = {
  hetzner: env.ZILL_DEV_HETZNER_TOKEN,
  digitalocean: env.ZILL_DEV_DIGITALOCEAN_TOKEN,
};
const cloudserver = await lookup('cloudserver').then(
  () => true,
  () => false,
);

describe.runIf(cloudserver)(
  'creating a server at a provider, on cloudserver',
  () => {
    let engine: INestApplicationContext;
    let api: Awaited<ReturnType<typeof createTestApp>>;
    let db: DataSource;
    let owner: string;
    let teamId: string;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [
          TypeOrmModule.forRootAsync({
            useFactory: () => databaseOptions(loadConfig().databaseUrl),
          }),
          EngineWorkersModule,
        ],
      }).compile();
      // Clean up before init(), which starts the worker and the sweep.
      db = moduleRef.get(DataSource);
      await resetDatabase(db);
      await moduleRef
        .get<Queue>(getQueueToken(ENGINE_QUEUE))
        .obliterate({ force: true });
      engine = await moduleRef.init();
      // The whole API, without workers: this file's engine runs its jobs.
      api = await createTestApp();
      owner = sessionCookie(
        await request(api.http).post('/setup').send({
          name: 'Owner',
          email: 'owner@example.test',
          password: 'a long enough password',
          token: SETUP_TOKEN,
        }),
      );
      teamId = (
        await request(api.http)
          .post('/teams')
          .set('Cookie', owner)
          .send({ name: 'Ops' })
      ).body.id;
    });

    afterAll(async () => {
      // Closing the engine waits for a job still running, so its ids are recorded.
      const providers = engine?.get(CloudProviders);
      await engine?.close();
      // A machine a failed test left behind would hold cloudserver: delete it.
      for (const row of ((await api?.dataSource
        ?.query(
          'SELECT provider, provider_id, provider_firewall_id FROM servers WHERE provider IS NOT NULL',
        )
        .catch(() => [])) ?? []) as {
        provider: ProviderKind;
        provider_id: string | null;
        provider_firewall_id: string | null;
      }[]) {
        const provider = providers.get(row.provider);
        const token = TOKENS[row.provider];
        if (row.provider_id)
          await provider.deleteMachine(token, row.provider_id).catch(() => {});
        if (row.provider_firewall_id)
          await provider
            .deleteFirewall(token, row.provider_firewall_id)
            .catch(() => {});
      }
      await api?.app.close();
    }, 20 * MINUTE);

    it.each([
      ['hetzner', 'fsn1'],
      ['digitalocean', 'fra1'],
    ] as const)(
      '%s: creates it, bootstraps it to ready, and removes it with its machine',
      async (provider, region) => {
        const team = (path: string) => `/teams/${teamId}${path}`;
        await request(api.http)
          .put(team(`/integrations/${provider}`))
          .set('Cookie', owner)
          .send({ token: TOKENS[provider] })
          .expect(200);
        const sizes = (
          await request(api.http)
            .get(team(`/integrations/${provider}/regions/${region}/sizes`))
            .set('Cookie', owner)
            .expect(200)
        ).body as { name: string; memoryMb: number }[];
        expect(sizes.every((s) => s.memoryMb >= 2048)).toBe(true);

        const created = await request(api.http)
          .post(team('/servers/create'))
          .set('Cookie', owner)
          .send({
            provider,
            name: `cloud-${provider}`,
            region,
            size: sizes[0].name,
          })
          .expect(201);
        const serverId = created.body.id as string;
        expect(created.body).toMatchObject({
          status: 'creating',
          provider,
          region,
          size: sizes[0].name,
          host: '',
          user: 'root',
          latestRun: { playbook: 'server_create' },
        });

        // Creation, then the bootstrap: up to 15 minutes on a fresh cloudserver.
        const deadline = Date.now() + 15 * MINUTE;
        let server = created.body as Record<string, unknown>;
        while (
          !['ready', 'failed', 'unreachable'].includes(
            server.status as string,
          ) &&
          Date.now() < deadline
        ) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          server = (
            await request(api.http)
              .get(team(`/servers/${serverId}`))
              .set('Cookie', owner)
          ).body;
        }
        const runs = (
          await request(api.http)
            .get(team(`/servers/${serverId}/runs`))
            .set('Cookie', owner)
        ).body as { id: string; playbook: string; status: string }[];
        const log = async (playbook: string) =>
          (
            await request(api.http)
              .get(
                team(
                  `/servers/${serverId}/runs/${runs.find((r) => r.playbook === playbook)?.id}`,
                ),
              )
              .set('Cookie', owner)
          ).body.log as string;
        const createLog = await log('server_create');
        if (server.status !== 'ready')
          throw new Error(
            `The server is ${server.status as string}.\n${createLog}\n${await log('server_bootstrap')}`,
          );

        expect(runs.map((r) => [r.playbook, r.status])).toEqual([
          ['server_bootstrap', 'success'],
          ['server_create', 'success'],
        ]);
        expect(server).toMatchObject({
          status: 'ready',
          providerId: expect.any(String),
          hostKeyFingerprint: expect.stringMatching(/^SHA256:/),
        });
        expect(server.host).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
        expect(createLog).toContain('Zillsh: SSH answers as root.');
        expect(createLog).not.toContain('PRIVATE KEY');
        expect(createLog).not.toContain(TOKENS[provider]);
        const [row] = await db.query(
          'SELECT host_private_key, provider_firewall_id FROM servers WHERE id = $1',
          [serverId],
        );
        expect(row).toMatchObject({
          host_private_key: null,
          provider_firewall_id: expect.any(String),
        });

        // Removed with its machine and firewall.
        const removed = await request(api.http)
          .delete(team(`/servers/${serverId}`))
          .set('Cookie', owner)
          .send({ deleteMachine: true })
          .expect(200);
        expect(removed.body).toEqual({
          machineDeleted: true,
          machineId: server.providerId,
          firewallId: row.provider_firewall_id,
          error: null,
        });
        const providers = engine.get(CloudProviders).get(provider);
        expect(
          await providers.machine(
            TOKENS[provider],
            server.providerId as string,
          ),
        ).toBeNull();
        // The integration can go now that no server was created through it.
        await request(api.http)
          .delete(team(`/integrations/${provider}`))
          .set('Cookie', owner)
          .expect(204);
      },
      20 * MINUTE,
    );
  },
);
