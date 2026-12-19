import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-121 (M28): each restore is recorded with its instance, the backup it
 * restored and its run, so the instance's History lists it. It goes with the
 * instance, as its updates do; a deleted backup leaves it with none. Restores
 * from before have no row: nothing recorded which backup they restored.
 */
export class Restores1797708666675 implements MigrationInterface {
  name = 'Restores1797708666675';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "restores" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "instance_id" character varying(8) NOT NULL, "backup_id" uuid, "run_id" uuid NOT NULL, "created_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1616b6cbb2df0bdeb75607c91f8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4873160a49ae15fb21eed3cc6b" ON "restores" ("instance_id", "created_at")`,
    );
    await queryRunner.query(
      `ALTER TABLE "restores" ADD CONSTRAINT "FK_3c20fa6a74002bd804878284805" FOREIGN KEY ("instance_id") REFERENCES "instances"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "restores" ADD CONSTRAINT "FK_994da4b9758e793081278cb1fb3" FOREIGN KEY ("backup_id") REFERENCES "backups"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "restores" ADD CONSTRAINT "FK_008f8390e03641346ac661731a5" FOREIGN KEY ("run_id") REFERENCES "runs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "restores" ADD CONSTRAINT "FK_66b0d88ada58165941ce8dbb655" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "restores"`);
  }
}
