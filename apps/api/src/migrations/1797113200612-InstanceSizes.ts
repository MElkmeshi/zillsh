import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-089: an instance's daily size readings, its database's and its
 * filestore's, one row per instance and UTC day. They go with the instance.
 */
export class InstanceSizes1797113200612 implements MigrationInterface {
  name = 'InstanceSizes1797113200612';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "instance_sizes" ("instance_id" character varying(8) NOT NULL, "day" date NOT NULL, "database_bytes" bigint NOT NULL, "filestore_bytes" bigint NOT NULL, "read_at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_097948610c1c1167e8ecb136b09" PRIMARY KEY ("instance_id", "day"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "instance_sizes" ADD CONSTRAINT "FK_d04cf6dcd269d2fd98a5dca205f" FOREIGN KEY ("instance_id") REFERENCES "instances"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "instance_sizes" DROP CONSTRAINT "FK_d04cf6dcd269d2fd98a5dca205f"`,
    );
    await queryRunner.query(`DROP TABLE "instance_sizes"`);
  }
}
