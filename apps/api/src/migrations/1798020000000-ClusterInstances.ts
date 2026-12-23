import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-133 (decision 0017): an instance in the cluster has no ports of a server,
 * but a volume of a size, and a record of what runs there. Existing rows
 * change in nothing.
 */
export class ClusterInstances1798020000000 implements MigrationInterface {
  name = 'ClusterInstances1798020000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const column of ['http_port', 'gevent_port'])
      await queryRunner.query(
        `ALTER TABLE "instances" ALTER COLUMN "${column}" DROP NOT NULL`,
      );
    await queryRunner.query(`ALTER TABLE "instances" ADD "volume_gb" integer`);
    await queryRunner.query(`ALTER TABLE "instances" ADD "cluster" jsonb`);
  }

  /** Fails while an instance is in the cluster: remove those first. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "instances" DROP COLUMN "cluster"`);
    await queryRunner.query(`ALTER TABLE "instances" DROP COLUMN "volume_gb"`);
    for (const column of ['gevent_port', 'http_port'])
      await queryRunner.query(
        `ALTER TABLE "instances" ALTER COLUMN "${column}" SET NOT NULL`,
      );
  }
}
