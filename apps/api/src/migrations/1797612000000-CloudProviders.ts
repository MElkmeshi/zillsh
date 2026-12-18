import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-110 (decision 0012, M23): a server Zillsh creates at Hetzner or
 * DigitalOcean records its provider, the provider's ids for its machine and
 * firewall, its region and size, and, until its machine is created, the
 * private half of the host key Zillsh made for it (encrypted). Every server
 * before is one added by its address: all null. Its status may now be
 * `creating`, and a team's integrations may be `hetzner` or `digitalocean`:
 * both columns are free text already.
 */
export class CloudProviders1797612000000 implements MigrationInterface {
  name = 'CloudProviders1797612000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "servers" ADD "provider" character varying(16)`,
    );
    await queryRunner.query(`ALTER TABLE "servers" ADD "provider_id" text`);
    await queryRunner.query(
      `ALTER TABLE "servers" ADD "provider_firewall_id" text`,
    );
    await queryRunner.query(`ALTER TABLE "servers" ADD "region" text`);
    await queryRunner.query(`ALTER TABLE "servers" ADD "size" text`);
    await queryRunner.query(
      `ALTER TABLE "servers" ADD "host_private_key" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const column of [
      'host_private_key',
      'size',
      'region',
      'provider_firewall_id',
      'provider_id',
      'provider',
    ])
      await queryRunner.query(`ALTER TABLE "servers" DROP COLUMN "${column}"`);
  }
}
