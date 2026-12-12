// The daily expiry probe (decision 0009, point 10): Zillsh reads the expiry
// of every certificate it issued from what each domain really serves. With
// certbot renewing 30 days ahead, fewer than 14 days left means automatic
// renewal is failing: certificate_expiring, once per domain until its expiry
// moves later. The engine runs it daily (CERTIFICATES_PROBE).
import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { loadConfig } from '../../config/config.js';
import { ActivityService } from '../activity/activity.service.js';
import { AlertsService } from '../monitoring/alerts.service.js';
import { DnsResolver, readCertificateExpiry } from './domain-check.js';

export const EXPIRY_WARNING_DAYS = 14;
const DAY_MS = 24 * 60 * 60_000;
/** Domains probed at once: each takes at most 10 s. */
const AT_ONCE = 10;

/** Fewer than 14 days left, or none. */
export const expiringSoon = (expiresAt: Date, now: Date) =>
  expiresAt.getTime() - now.getTime() < EXPIRY_WARNING_DAYS * DAY_MS;

/** Expiring soon, and not warned about yet: never, or for an earlier expiry. */
export const shouldWarn = (
  expiresAt: Date,
  warnedFor: Date | null,
  now: Date,
) =>
  expiringSoon(expiresAt, now) &&
  (warnedFor === null || expiresAt.getTime() > warnedFor.getTime());

interface Probed {
  id: string;
  name: string;
  expiry_warned_for: Date | null;
  instance_id: string;
  instance: string;
  team_id: string;
}

@Injectable()
export class CertificateProbe {
  private readonly logger = new Logger(CertificateProbe.name);
  private readonly production = loadConfig().production;

  constructor(
    private readonly dataSource: DataSource,
    private readonly alerts: AlertsService,
    private readonly activity: ActivityService,
    private readonly dns: DnsResolver,
  ) {}

  /** The expiry of the certificate `name` serves. Rejects with a safe message. */
  read(name: string): Promise<Date> {
    return readCertificateExpiry(name, {
      production: this.production,
      resolve: (host) => this.dns.resolve(host),
    });
  }

  /**
   * Probes every issued certificate of the teams on Let's Encrypt, and
   * records what each domain serves. Returns how many it read. A domain that
   * can't be read is skipped until the next day.
   */
  async probeAll(now = new Date()): Promise<number> {
    const rows: Probed[] = await this.dataSource.query(
      `SELECT d.id, d.name, d.expiry_warned_for, i.id AS instance_id, i.name AS instance, i.team_id
       FROM instance_domains d
       JOIN instances i ON i.id = d.instance_id
       JOIN teams t ON t.id = i.team_id
       WHERE d.certificate = 'issued' AND t.tls = 'letsencrypt' AND i.status <> 'removing'
       ORDER BY i.team_id, i.id, d.name`,
    );
    const changed = new Map<string, string>();
    let read = 0;
    for (let start = 0; start < rows.length; start += AT_ONCE)
      await Promise.all(
        rows.slice(start, start + AT_ONCE).map(async (row) => {
          if (!(await this.probe(row, now))) return;
          read++;
          changed.set(row.instance_id, row.team_id);
        }),
      );
    for (const [instanceId, teamId] of changed)
      await this.activity.changed(teamId, { kind: 'domains', id: instanceId });
    return read;
  }

  private async probe(row: Probed, now: Date): Promise<boolean> {
    let expiresAt: Date;
    try {
      expiresAt = await this.read(row.name);
    } catch (error) {
      this.logger.warn(
        `Could not read the certificate of ${row.name}: ${(error as Error).message}`,
      );
      return false;
    }
    // Only while still issued: a run may have changed it meanwhile.
    const [, stored]: [unknown[], number] = await this.dataSource.query(
      `UPDATE instance_domains SET certificate_expires_at = $2
       WHERE id = $1 AND certificate = 'issued' RETURNING id`,
      [row.id, expiresAt],
    );
    if (!stored || !shouldWarn(expiresAt, row.expiry_warned_for, now))
      return stored > 0;
    // Claimed in Postgres, so two probes never warn twice for one expiry.
    const [, claimed]: [unknown[], number] = await this.dataSource.query(
      `UPDATE instance_domains SET expiry_warned_for = $2
       WHERE id = $1 AND (expiry_warned_for IS NULL OR expiry_warned_for < $2) RETURNING id`,
      [row.id, expiresAt],
    );
    if (claimed)
      await this.alerts.certificateExpiring({
        teamId: row.team_id,
        instanceId: row.instance_id,
        instanceName: row.instance,
        domain: row.name,
        expiresAt,
        now,
      });
    return true;
  }
}
