// Cloudflare's API, as Zillsh uses it (decision 0012, M21): check a team's
// token, and list the zones it can see. The base URL is ZILL_CLOUDFLARE_API_URL,
// Cloudflare's own when unset. Success is the HTTP status and `success`, never
// an error code. A failure is a CloudflareError whose message names it plainly
// and never holds the token, the Authorization header or Cloudflare's text.
import { Injectable } from '@nestjs/common';
import { loadConfig } from '../../config/config.js';

export const CLOUDFLARE_TIMEOUT_MS = 10_000;
/** Cloudflare's largest page of zones. */
export const ZONES_PER_PAGE = 50;
/** 50 pages of 50: a token that sees more zones than that is cut short. */
const MAX_PAGES = 50;

export const REFUSED = 'Cloudflare refused the token';
export const NO_ANSWER = "Cloudflare didn't answer";

/** Why a call to Cloudflare failed, in words safe to store, log and show. */
export class CloudflareError extends Error {
  override name = 'CloudflareError';
}

export interface CloudflareOptions {
  baseUrl: string;
  timeoutMs?: number;
  /** Tests only. */
  fetch?: typeof fetch;
}

/** One GET with the token, its JSON body, or a CloudflareError. */
async function get(
  path: string,
  token: string,
  {
    baseUrl,
    timeoutMs = CLOUDFLARE_TIMEOUT_MS,
    fetch: send = fetch,
  }: CloudflareOptions,
): Promise<Record<string, unknown>> {
  let response: Response;
  let body: unknown;
  try {
    response = await send(`${baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': 'Zillsh',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    body = await response.json().catch(() => undefined);
  } catch {
    // Its message may name the request: never pass it on.
    throw new CloudflareError(NO_ANSWER);
  }
  const answer = (body ?? {}) as Record<string, unknown>;
  const { status } = response;
  if (status === 429)
    throw new CloudflareError(
      'Cloudflare is limiting requests: try again in a few minutes',
    );
  if (status >= 400 && status < 500) throw new CloudflareError(REFUSED);
  if (status < 200 || status >= 300)
    throw new CloudflareError(`Cloudflare answered with HTTP ${status}`);
  if (body === undefined || typeof body !== 'object')
    throw new CloudflareError("Cloudflare's answer wasn't understood");
  if (answer.success !== true) throw new CloudflareError(REFUSED);
  return answer;
}

/** GET /user/tokens/verify: resolves when the token is valid and active. */
export async function verifyToken(
  token: string,
  options: CloudflareOptions,
): Promise<void> {
  const { result } = await get('/user/tokens/verify', token, options);
  const { status } = (result ?? {}) as { status?: unknown };
  // A disabled or expired token is valid but unusable.
  if (status !== undefined && status !== 'active')
    throw new CloudflareError(REFUSED);
}

/**
 * GET /zones, page by page: the names of the zones the token can see,
 * lower-case and sorted.
 */
export async function listZones(
  token: string,
  options: CloudflareOptions,
): Promise<string[]> {
  const names = new Set<string>();
  for (let page = 1, pages = 1; page <= pages && page <= MAX_PAGES; page++) {
    const answer = await get(
      `/zones?page=${page}&per_page=${ZONES_PER_PAGE}`,
      token,
      options,
    );
    if (!Array.isArray(answer.result))
      throw new CloudflareError("Cloudflare's answer wasn't understood");
    for (const zone of answer.result as unknown[]) {
      const { name } = (zone ?? {}) as { name?: unknown };
      if (typeof name === 'string' && name) names.add(name.toLowerCase());
    }
    const { total_pages } = (answer.result_info ?? {}) as {
      total_pages?: unknown;
    };
    pages = typeof total_pages === 'number' ? total_pages : page;
  }
  return [...names].sort();
}

/**
 * The zone a domain is in: the one it equals or ends in with a dot, the
 * longest when several match. Null when none does.
 */
export function zoneOf(name: string, zones: string[]): string | null {
  const host = name.toLowerCase();
  let found: string | null = null;
  for (const zone of zones)
    if (
      (host === zone || host.endsWith(`.${zone}`)) &&
      zone.length > (found?.length ?? 0)
    )
      found = zone;
  return found;
}

/** The API at ZILL_CLOUDFLARE_API_URL. */
@Injectable()
export class CloudflareApi {
  private readonly options: CloudflareOptions = {
    baseUrl: loadConfig().cloudflareApiUrl,
  };

  verifyToken(token: string): Promise<void> {
    return verifyToken(token, this.options);
  }

  listZones(token: string): Promise<string[]> {
    return listZones(token, this.options);
  }
}
