import type { MigrationInterface, QueryRunner } from 'typeorm';

/** M17's two new kinds (T-084). Fixed here, as they were then. */
const KINDS = ['domains_failed', 'certificate_expiring'];

/**
 * T-086, the owner's call (decision 0009): every destination that existed
 * before M17 also takes `domains_failed` and `certificate_expiring`, each
 * appended once, skipped where it is ticked already. Safe to run again.
 * Destinations created from now on take what their creator picks.
 */
export class DomainAlerts1797106988950 implements MigrationInterface {
  name = 'DomainAlerts1797106988950';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const kind of KINDS)
      await queryRunner.query(
        `UPDATE "destinations" SET "events" = array_append("events", $1::text)
         WHERE NOT ($1::text = ANY ("events"))`,
        [kind],
      );
  }

  /**
   * Takes both kinds off every destination, ticked by `up` or not: which
   * were is not recorded. A destination that has nothing else keeps them,
   * since its events are never empty.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "destinations"
       SET "events" = array_remove(array_remove("events", $1::text), $2::text)
       WHERE "events" && ARRAY[$1, $2]::text[]
         AND NOT "events" <@ ARRAY[$1, $2]::text[]`,
      KINDS,
    );
  }
}
