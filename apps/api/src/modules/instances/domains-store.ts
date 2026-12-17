// An instance's domains as runs read and record them. The engine reads the
// domains when a run starts, and records each domain's certificate from the
// result's `domains` (playbook-contract.md, Domains).
import type { EntityManager } from 'typeorm';
import { inDomainOrder } from './domain-rules.js';
import {
  CERTIFICATE_STATES,
  type CertificateState,
  type Challenge,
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

export interface RecordOptions {
  /** instance_configure: it asks for no certificate. */
  issuedOnly?: boolean;
  /** Each domain's challenge in the run, by name; `http` when missing. */
  challenges?: Record<string, Challenge>;
  /** The names the run put in zill_renew. */
  renewed?: string[];
}

/**
 * Records each reported domain's certificate, by name, on the instance's
 * domains. From instance_configure (`issuedOnly`), only issued ones: it asks
 * for no certificate, so it reports `none` where the last domains run said
 * `failed` (T-083). Returns how many reported an error.
 *
 * How a certificate was proven (T-104) changes only when certbot got it in
 * this run: a first certificate, or a renewal without error. Otherwise the
 * certificate is the one proven before, whatever the challenge now, so a
 * `cloudflare` one is still renewed by Zillsh after its domain went `http`.
 */
export async function recordCertificates(
  db: EntityManager,
  instanceId: string,
  result: unknown,
  { issuedOnly = false, challenges = {}, renewed = [] }: RecordOptions = {},
): Promise<number> {
  const reported = reportedDomains(result);
  for (const d of reported) {
    if (!issuedOnly)
      // SET reads the row as it was: `certificate` there is the previous state.
      await db.query(
        `UPDATE instance_domains
         SET certificate = $3, certificate_expires_at = $4, certificate_error = $5,
             certificate_challenge = CASE
               WHEN $3::varchar <> 'issued' THEN NULL
               WHEN certificate <> 'issued' OR certificate_challenge IS NULL
                 OR ($7 AND $5::text IS NULL) THEN $6
               ELSE certificate_challenge END
         WHERE instance_id = $1 AND name = $2`,
        [
          instanceId,
          d.name,
          d.certificate,
          d.expiresAt,
          d.error,
          challenges[d.name] ?? 'http',
          renewed.includes(d.name),
        ],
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
