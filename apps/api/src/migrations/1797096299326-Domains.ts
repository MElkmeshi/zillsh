import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An instance's domains (T-084): unique across Zillsh, one main per instance,
 * which can't redirect. Each instance gets its host name as its main domain.
 * Before T-083, a deploy on Let's Encrypt failed without its certificate, so
 * an instance with a database there has one: `issued`, its expiry unknown
 * until the next run or the daily probe reads it. Also each instance's latest
 * domains run, so "anything running on the instance" sees it.
 */
export class Domains1797096299326 implements MigrationInterface {
  name = 'Domains1797096299326';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "instance_domains" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "instance_id" character varying(8) NOT NULL, "name" character varying(253) NOT NULL, "main" boolean NOT NULL DEFAULT false, "redirect" boolean NOT NULL DEFAULT false, "certificate" character varying(16) NOT NULL DEFAULT 'none', "certificate_expires_at" TIMESTAMP WITH TIME ZONE, "certificate_error" text, "expiry_warned_for" TIMESTAMP WITH TIME ZONE, "check" jsonb, "checked_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_instance_domains_main_serves" CHECK (NOT (main AND redirect)), CONSTRAINT "PK_b491c347aa2810729c8d0a22c7d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_1ca2e1825e99b789bd8011db10" ON "instance_domains" ("name") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_instance_domains_main" ON "instance_domains" ("instance_id") WHERE main`,
    );
    await queryRunner.query(
      `ALTER TABLE "instances" ADD "domains_run_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "instance_domains" ADD CONSTRAINT "FK_a8ec09460fb976a647e8ccb030e" FOREIGN KEY ("instance_id") REFERENCES "instances"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `INSERT INTO "instance_domains" ("instance_id", "name", "main", "certificate", "created_at")
       SELECT i.id, i.hostname, true,
              CASE WHEN t.tls = 'letsencrypt' AND i.current_update_id IS NOT NULL
                   THEN 'issued' ELSE 'none' END,
              i.created_at
       FROM "instances" i JOIN "teams" t ON t.id = i.team_id`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "instance_domains" DROP CONSTRAINT "FK_a8ec09460fb976a647e8ccb030e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "instances" DROP COLUMN "domains_run_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_instance_domains_main"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1ca2e1825e99b789bd8011db10"`,
    );
    await queryRunner.query(`DROP TABLE "instance_domains"`);
  }
}
