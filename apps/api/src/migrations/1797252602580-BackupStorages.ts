import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-093 (decision 0011): a team has several backup storages, S3, SFTP or a
 * folder on one of its servers, one of them its default. A team's storage
 * becomes "Backups", an S3 storage and its default; every instance follows
 * the default, and every backup points to the storage that holds it.
 *
 * Down keeps each team's default if it is an S3 storage, and deletes the rows
 * of the other storages and of their backups (not their files).
 */
export class BackupStorages1797252602580 implements MigrationInterface {
  name = 'BackupStorages1797252602580';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // An id of its own, instead of its team's.
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD "id" uuid NOT NULL DEFAULT gen_random_uuid()`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" DROP CONSTRAINT "PK_b700fc1f20da070c03bf3442096"`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD CONSTRAINT "PK_83a023f649cdeaa3677d54d6c75" PRIMARY KEY ("id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD "name" character varying(60) NOT NULL DEFAULT 'Backups', ADD "kind" character varying(16) NOT NULL DEFAULT 's3', ADD "is_default" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ALTER COLUMN "name" DROP DEFAULT, ALTER COLUMN "kind" DROP DEFAULT, ALTER COLUMN "is_default" SET DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD "status" character varying(16) NOT NULL DEFAULT 'ready', ADD "host" character varying(253), ADD "port" integer, ADD "sftp_user" character varying(64), ADD "path" character varying(300), ADD "host_key" text, ADD "public_key" character varying, ADD "private_key" text, ADD "password" text, ADD "server_id" uuid, ADD "folder" character varying(300), ADD "run_id" uuid, ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    // Only an S3 storage has these.
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ALTER COLUMN "endpoint" DROP NOT NULL, ALTER COLUMN "region" DROP NOT NULL, ALTER COLUMN "bucket" DROP NOT NULL, ALTER COLUMN "access_key" DROP NOT NULL, ALTER COLUMN "secret_key" DROP NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_5ee45e69cc1c53cf0f9c749442" ON "backup_storages" ("team_id", "name")`,
    );
    // At most one default per team, and one backup folder per server.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_backup_storages_default" ON "backup_storages" ("team_id") WHERE is_default`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_backup_storages_server" ON "backup_storages" ("server_id") WHERE server_id IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD CONSTRAINT "FK_a9b4e553328199997049947abbc" FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD CONSTRAINT "FK_f4e3acbb1cb4a32d591670f517b" FOREIGN KEY ("run_id") REFERENCES "runs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // Every instance follows its team's default.
    await queryRunner.query(
      `ALTER TABLE "instances" ADD "backup_storage_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "instances" ADD CONSTRAINT "FK_b0a5cb69206ca727afc9909896a" FOREIGN KEY ("backup_storage_id") REFERENCES "backup_storages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    // Every backup is in its team's storage. A team without one could read
    // none of its backups: their rows go.
    await queryRunner.query(`ALTER TABLE "backups" ADD "storage_id" uuid`);
    await queryRunner.query(
      `UPDATE "backups" b SET "storage_id" = s."id" FROM "backup_storages" s WHERE s."team_id" = b."team_id"`,
    );
    await queryRunner.query(`DELETE FROM "backups" WHERE "storage_id" IS NULL`);
    await queryRunner.query(
      `ALTER TABLE "backups" ALTER COLUMN "storage_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5f0b642b0ec4916e445ae7e980" ON "backups" ("storage_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "backups" ADD CONSTRAINT "FK_5f0b642b0ec4916e445ae7e980f" FOREIGN KEY ("storage_id") REFERENCES "backup_storages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "backups" DROP CONSTRAINT "FK_5f0b642b0ec4916e445ae7e980f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "instances" DROP CONSTRAINT "FK_b0a5cb69206ca727afc9909896a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "instances" DROP COLUMN "backup_storage_id"`,
    );
    // One storage per team again: its default, when that is an S3 storage.
    await queryRunner.query(
      `DELETE FROM "backups" WHERE "storage_id" IN (SELECT "id" FROM "backup_storages" WHERE NOT ("is_default" AND "kind" = 's3'))`,
    );
    await queryRunner.query(
      `DELETE FROM "backup_storages" WHERE NOT ("is_default" AND "kind" = 's3')`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5f0b642b0ec4916e445ae7e980"`,
    );
    await queryRunner.query(`ALTER TABLE "backups" DROP COLUMN "storage_id"`);

    await queryRunner.query(
      `ALTER TABLE "backup_storages" DROP CONSTRAINT "FK_f4e3acbb1cb4a32d591670f517b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" DROP CONSTRAINT "FK_a9b4e553328199997049947abbc"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_backup_storages_server"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_backup_storages_default"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5ee45e69cc1c53cf0f9c749442"`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ALTER COLUMN "endpoint" SET NOT NULL, ALTER COLUMN "region" SET NOT NULL, ALTER COLUMN "bucket" SET NOT NULL, ALTER COLUMN "access_key" SET NOT NULL, ALTER COLUMN "secret_key" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" DROP COLUMN "created_at", DROP COLUMN "run_id", DROP COLUMN "folder", DROP COLUMN "server_id", DROP COLUMN "password", DROP COLUMN "private_key", DROP COLUMN "public_key", DROP COLUMN "host_key", DROP COLUMN "path", DROP COLUMN "sftp_user", DROP COLUMN "port", DROP COLUMN "host", DROP COLUMN "status", DROP COLUMN "is_default", DROP COLUMN "kind", DROP COLUMN "name"`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" DROP CONSTRAINT "PK_83a023f649cdeaa3677d54d6c75"`,
    );
    await queryRunner.query(
      `ALTER TABLE "backup_storages" ADD CONSTRAINT "PK_b700fc1f20da070c03bf3442096" PRIMARY KEY ("team_id")`,
    );
    await queryRunner.query(`ALTER TABLE "backup_storages" DROP COLUMN "id"`);
  }
}
