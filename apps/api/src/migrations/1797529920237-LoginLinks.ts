import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * T-107 (decision 0012, M22): Zillsh's one key for login links, a single
 * row made on first need, its private key encrypted; and whether each
 * instance's odoo.conf has the login lines. Every instance that exists starts
 * without them, until its next deploy or restart.
 */
export class LoginLinks1797529920237 implements MigrationInterface {
  name = 'LoginLinks1797529920237';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "login_key" ("id" smallint NOT NULL DEFAULT '1', "private_key" text NOT NULL, "public_key" character varying(44) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_f2193ca841cdc9c5091a605792" CHECK ("id" = 1), CONSTRAINT "PK_205edbc265ff104a260bd73809a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "instances" ADD "login_ready" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "instances" DROP COLUMN "login_ready"`,
    );
    await queryRunner.query(`DROP TABLE "login_key"`);
  }
}
