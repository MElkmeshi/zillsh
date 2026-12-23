import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-132 (decision 0017): a server is reached over SSH, as every one before
 * this is, or it is the cluster Zillsh runs in, of which there is at most one
 * and which has no address, user or key. Existing rows change in nothing but
 * their new kind, `ssh`.
 */
export class Clusters1798003200000 implements MigrationInterface {
  name = 'Clusters1798003200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "servers" ADD "kind" character varying(16) NOT NULL DEFAULT 'ssh'`,
    );
    for (const column of ['host', 'ssh_user', 'private_key', 'public_key'])
      await queryRunner.query(
        `ALTER TABLE "servers" ALTER COLUMN "${column}" DROP NOT NULL`,
      );
    await queryRunner.query(
      `ALTER TABLE "servers" ADD CONSTRAINT "CHK_servers_kind" CHECK (kind = 'cluster' OR (kind = 'ssh' AND host IS NOT NULL AND ssh_user IS NOT NULL AND private_key IS NOT NULL AND public_key IS NOT NULL))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_servers_cluster" ON "servers" ("kind") WHERE kind = 'cluster'`,
    );
  }

  /** Fails while the cluster is among the servers: remove it first. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_servers_cluster"`);
    await queryRunner.query(
      `ALTER TABLE "servers" DROP CONSTRAINT "CHK_servers_kind"`,
    );
    for (const column of ['host', 'ssh_user', 'private_key', 'public_key'])
      await queryRunner.query(
        `ALTER TABLE "servers" ALTER COLUMN "${column}" SET NOT NULL`,
      );
    await queryRunner.query(`ALTER TABLE "servers" DROP COLUMN "kind"`);
  }
}
