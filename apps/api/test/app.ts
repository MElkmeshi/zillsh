import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';

/**
 * Boots the whole API against the test database. `override` may replace
 * providers, such as SshExec with a stand-in.
 */
export async function createTestApp(
  override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
) {
  const moduleRef = await override(
    Test.createTestingModule({ imports: [AppModule] }),
  ).compile();
  const app: INestApplication<App> = moduleRef.createNestApplication({
    rawBody: true,
  });
  await app.init();
  return { app, http: app.getHttpServer(), dataSource: app.get(DataSource) };
}

/** Empties every table, for tests that need a fresh install. */
export async function resetDatabase(dataSource: DataSource) {
  const tables = dataSource.entityMetadatas.map(
    (meta) => `"${meta.tableName}"`,
  );
  if (tables.length)
    await dataSource.query(`TRUNCATE ${tables.join(', ')} CASCADE`);
}

/**
 * The team's default backup storage, an S3 one named "Backups" stored
 * directly when it has none, for tests that insert backups. Its id.
 */
export async function defaultStorage(
  dataSource: DataSource,
  teamId: string,
): Promise<string> {
  const [row] = (await dataSource.query(
    `INSERT INTO backup_storages (team_id, name, kind, is_default, endpoint, region, bucket, access_key, secret_key)
     VALUES ($1, 'Backups', 's3', true, 'http://s3.invalid', 'us-east-1', 'b', 'k', 'not-used')
     ON CONFLICT (team_id) WHERE is_default DO UPDATE SET is_default = true
     RETURNING id`,
    [teamId],
  )) as { id: string }[];
  return row.id;
}

/** The session cookie from a response, ready to send back. */
export function sessionCookie(res: {
  headers: Record<string, unknown>;
}): string {
  const cookies = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  const session = cookies.find((cookie) => cookie.startsWith('zill_session='));
  if (!session) throw new Error('No session cookie in the response');
  return session.split(';')[0];
}
