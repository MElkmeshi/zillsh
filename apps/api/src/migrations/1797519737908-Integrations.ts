import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-104 (decision 0012, M21): a team's integrations, its Cloudflare token
 * today, one per team and kind, the token encrypted. Each domain records how
 * its certificate was proven: every certificate issued before is `http`.
 */
export class Integrations1797519737908 implements MigrationInterface {
  name = 'Integrations1797519737908';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "team_integrations" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "team_id" uuid NOT NULL, "kind" character varying(16) NOT NULL, "token" text NOT NULL, "tested_at" TIMESTAMP WITH TIME ZONE NOT NULL, "test_error" text, "zones" jsonb NOT NULL DEFAULT '[]'::jsonb, "added_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9c860aeaa3cc345768bb2a0d0b0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_5097a01460913a1f1823879593" ON "team_integrations" ("team_id", "kind")`,
    );
    await queryRunner.query(
      `ALTER TABLE "team_integrations" ADD CONSTRAINT "FK_3793fedb333bb1b939c358a0a2f" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "instance_domains" ADD "certificate_challenge" character varying(16)`,
    );
    // Before M21, every certificate was proven over HTTP.
    await queryRunner.query(
      `UPDATE "instance_domains" SET "certificate_challenge" = 'http' WHERE "certificate" = 'issued'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "instance_domains" DROP COLUMN "certificate_challenge"`,
    );
    await queryRunner.query(
      `ALTER TABLE "team_integrations" DROP CONSTRAINT "FK_3793fedb333bb1b939c358a0a2f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5097a01460913a1f1823879593"`,
    );
    await queryRunner.query(`DROP TABLE "team_integrations"`);
  }
}
