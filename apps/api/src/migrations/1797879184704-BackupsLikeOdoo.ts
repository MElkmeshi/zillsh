import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-124 (M29, decision 0015): a backup's contents (with the filestore, or
 * the database only), what it recorded of the instance (Odoo version,
 * repositories, odoo.conf lines encrypted, requirements.txt), its Odoo zip
 * once exported with the export's latest run, and an update's backup for a
 * new instance from one. Existing backups hold both files and recorded
 * nothing; each whose instance_backup run is still there gets the Odoo
 * version that run reported, so a new instance from it is checked up front.
 */
export class BackupsLikeOdoo1797879184704 implements MigrationInterface {
  name = 'BackupsLikeOdoo1797879184704';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "updates" ADD "backup_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "backups" ADD "filestore" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "backups" ADD "odoo_version" character varying(8)`,
    );
    await queryRunner.query(`ALTER TABLE "backups" ADD "repositories" jsonb`);
    await queryRunner.query(`ALTER TABLE "backups" ADD "odoo_conf" text`);
    await queryRunner.query(`ALTER TABLE "backups" ADD "requirements" text`);
    await queryRunner.query(`ALTER TABLE "backups" ADD "zip_bytes" bigint`);
    await queryRunner.query(`ALTER TABLE "backups" ADD "export_run_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "updates" ADD CONSTRAINT "FK_b3d863de49b5210cbc07f099e93" FOREIGN KEY ("backup_id") REFERENCES "backups"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "backups" ADD CONSTRAINT "FK_320e861bffc3a1c68f78a2fae47" FOREIGN KEY ("export_run_id") REFERENCES "runs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `UPDATE "backups" b SET "odoo_version" = r."result"->>'odoo_version'
       FROM "runs" r
       WHERE r."id" = b."run_id" AND b."status" = 'success'
         AND r."result"->>'odoo_version' IN ('16.0', '17.0', '18.0', '19.0')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "backups" DROP CONSTRAINT "FK_320e861bffc3a1c68f78a2fae47"`,
    );
    await queryRunner.query(
      `ALTER TABLE "updates" DROP CONSTRAINT "FK_b3d863de49b5210cbc07f099e93"`,
    );
    await queryRunner.query(
      `ALTER TABLE "backups" DROP COLUMN "export_run_id"`,
    );
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "zip_bytes"`);
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "requirements"`);
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "odoo_conf"`);
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "repositories"`);
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "odoo_version"`);
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "filestore"`);
    await queryRunner.query(`ALTER TABLE "updates" DROP COLUMN "backup_id"`);
  }
}
