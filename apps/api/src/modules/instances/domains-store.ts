// An instance's domains as runs read and record them. The engine reads the
// domains when a run starts, and records each domain's certificate from the
// result's `domains` (playbook-contract.md, Domains).
import type { EntityManager } from 'typeorm';
import { inDomainOrder } from './domain-rules.js';
import {
  CERTIFICATE_STATES,
  type CertificateState,
  Domain,
} from './entities.js';

/** certbot's lines can be long; one is enough to show. */
const MAX_ERROR = 1000;

/** The instance's domains, main first, then in the order they were added. */
export async function domainsOf(
  db: EntityManager,
  instanceId: string,
): Promise<Domain[]> {
  return inDomainOrder(await db.findBy(Domain, { instanceId }));
}

export interface ReportedDomain {
  name: string;
  certificate: CertificateState;
  expiresAt: Date | null;
  error: string | null;
}

/** A result's `domains`, each read defensively: anything malformed is left out. */
export function reportedDomains(value: unknown): ReportedDomain[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const { name, certificate, expires_at, error } = (item ?? {}) as Record<
      string,
      unknown
    >;
    if (
      typeof name !== 'string' ||
      !(CERTIFICATE_STATES as readonly unknown[]).includes(certificate)
    )
      return [];
    const expiresAt =
      typeof expires_at === 'string' ? new Date(expires_at) : null;
    return [
      {
        name,
        certificate: certificate as CertificateState,
        expiresAt:
          expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
        error:
          typeof error === 'string' && error
            ? error.replaceAll('\u0000', '').slice(0, MAX_ERROR)
            : null,
      },
    ];
  });
}

/**
 * Records each reported domain's certificate, by name, on the instance's
 * domains. From instance_configure (`issuedOnly`), only issued ones: it asks
 * for no certificate, so it reports `none` where the last domains run said
 * `failed` (T-083). Returns how many reported an error.
 */
export async function recordCertificates(
  db: EntityManager,
  instanceId: string,
  result: unknown,
  { issuedOnly = false } = {},
): Promise<number> {
  const reported = reportedDomains(result);
  for (const d of reported) {
    if (!issuedOnly)
      await db.query(
        `UPDATE instance_domains
         SET certificate = $3, certificate_expires_at = $4, certificate_error = $5
         WHERE instance_id = $1 AND name = $2`,
        [instanceId, d.name, d.certificate, d.expiresAt, d.error],
      );
    // A configure renews nothing: a renewal's error stays until a run renews again.
    else if (d.certificate === 'issued')
      await db.query(
        `UPDATE instance_domains
         SET certificate_expires_at = $3,
             certificate_error = CASE WHEN certificate = 'issued' THEN certificate_error END,
             certificate = 'issued'
         WHERE instance_id = $1 AND name = $2`,
        [instanceId, d.name, d.expiresAt],
      );
  }
  return reported.filter((d) => d.error !== null).length;
}
