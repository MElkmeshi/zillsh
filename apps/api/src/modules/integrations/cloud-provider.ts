// The cloud providers Zillsh creates servers at (decision 0012, M23): one
// interface, with Hetzner Cloud's and DigitalOcean's implementations in their
// own files. Every call has a timeout and follows no redirect. A failure is a
// ProviderError whose message names it plainly and never holds the token or
// the Authorization header.

export const PROVIDER_KINDS = ['hetzner', 'digitalocean'] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

/** How Zillsh names each provider in messages. */
export const PROVIDER_NAMES: Record<ProviderKind, string> = {
  hetzner: 'Hetzner',
  digitalocean: 'DigitalOcean',
};

export const isProviderKind = (kind: string): kind is ProviderKind =>
  (PROVIDER_KINDS as readonly string[]).includes(kind);

export const PROVIDER_TIMEOUT_MS = 15_000;
/** The least memory a size offered has: 2 GB (decision 0012, M23 point 7). */
export const MIN_MEMORY_MB = 2048;
/** At most this many pages of any list. */
export const MAX_PAGES = 20;

/** Why a call to a provider failed, in words safe to store, log and show. */
export class ProviderError extends Error {
  override name = 'ProviderError';
}

/** A place machines are created in: Hetzner's location, DigitalOcean's region. */
export interface Region {
  /** The provider's own id for it: `fsn1`, `fra1`. */
  name: string;
  /** For people: "Falkenstein, DE", "Frankfurt 1". */
  label: string;
}

/** A machine size: Hetzner's server type, DigitalOcean's size. */
export interface Size {
  /** The provider's own id for it: `cpx22`, `s-2vcpu-4gb`. */
  name: string;
  cpus: number;
  memoryMb: number;
  diskGb: number;
  /** A month's price in that region, when the provider gives it. */
  monthlyPrice: number | null;
  currency: string | null;
}

export interface MachineState {
  /** Hetzner's `running`, DigitalOcean's `active`. */
  running: boolean;
  /** The public IPv4 address, once it has one. */
  ipv4: string | null;
}

export interface NewMachine {
  name: string;
  region: string;
  size: string;
  /** The #cloud-config. Holds keys: never logged. */
  userData: string;
  /** The firewall to put it behind at once, when the provider takes one at creation. */
  firewallId: string | null;
}

/** What Zillsh asks of a provider. Ubuntu 24.04 is the only image. */
export interface CloudProvider {
  readonly kind: ProviderKind;
  /** True: the firewall is created first and given to the machine; false: created after, for it. */
  readonly firewallFirst: boolean;
  /** Resolves when the token is accepted. */
  testToken(token: string): Promise<void>;
  /** The regions machines can be created in, in the provider's order. */
  regions(token: string): Promise<Region[]>;
  /** The sizes on sale in a region with at least 2 GB of memory, cheapest first. */
  sizes(token: string, region: string): Promise<Size[]>;
  /** A firewall that lets in only 22, 80 and 443. Its id. */
  createFirewall(
    token: string,
    name: string,
    machineId: string | null,
  ): Promise<string>;
  /** Its id. The provider's answer is never kept: Hetzner's holds a root password. */
  createMachine(token: string, machine: NewMachine): Promise<string>;
  /** Its state; null when the provider has no such machine. */
  machine(token: string, id: string): Promise<MachineState | null>;
  /** Resolves when it is deleted, or was gone already. */
  deleteMachine(token: string, id: string): Promise<void>;
  /** Resolves when it is deleted, or was gone already. */
  deleteFirewall(token: string, id: string): Promise<void>;
}

export interface ProviderOptions {
  baseUrl: string;
  timeoutMs?: number;
  /** Between tries of a firewall still in use. */
  retryDelayMs?: number;
  /** Tests only. */
  fetch?: typeof fetch;
}

export interface Answer {
  status: number;
  body: Record<string, unknown>;
}

/** A provider's error code and message from an error answer. */
export type ErrorReader = (body: Record<string, unknown>) => {
  code?: unknown;
  message?: unknown;
};

/** Reads a field of an answer without trusting its shape. */
export const field = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (at, key) =>
      at && typeof at === 'object'
        ? (at as Record<string, unknown>)[key]
        : undefined,
    value,
  );

export const notUnderstood = (name: string) =>
  new ProviderError(`${name}'s answer wasn't understood`);

/**
 * One call with the token. Resolves with the status and JSON body of any 2xx,
 * 404 or other 4xx answer, for the caller to judge. Rejects with a
 * ProviderError when nothing answered in time, for a refused token (401), a
 * limit on requests (429) or a server error (5xx).
 */
export async function request(
  name: string,
  {
    baseUrl,
    timeoutMs = PROVIDER_TIMEOUT_MS,
    fetch: send = fetch,
  }: ProviderOptions,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  token: string,
  body?: object,
): Promise<Answer> {
  let response: Response;
  let parsed: unknown;
  try {
    response = await send(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': 'Zillsh',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    parsed = text ? JSON.parse(text) : {};
  } catch {
    // Its message may name the request: never pass it on.
    throw new ProviderError(`${name} didn't answer`);
  }
  const { status } = response;
  if (status === 401) throw new ProviderError(`${name} refused the token`);
  if (status === 429)
    throw new ProviderError(
      `${name} is limiting requests: try again in a few minutes`,
    );
  if (status >= 500 || status < 200 || (status >= 300 && status < 400))
    throw new ProviderError(`${name} answered with HTTP ${status}`);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw notUnderstood(name);
  return { status, body: parsed as Record<string, unknown> };
}

/**
 * A refused request in plain words: what was refused, the provider's own
 * message cut to one short line (dropped if it holds the token), its status
 * and error code.
 */
export function refusal(
  name: string,
  what: string,
  { status, body }: Answer,
  read: ErrorReader,
  token: string,
): ProviderError {
  const { code, message } = read(body);
  // Hetzner's limit on servers is a 403 too, with its own code.
  if (status === 403 && code === 'forbidden')
    return new ProviderError(
      `${name} refused ${what}: the token isn't allowed to (is it read-only?)`,
    );
  const text =
    typeof message === 'string'
      ? message
          .replace(/\p{Cc}+/gu, ' ')
          .trim()
          .slice(0, 200)
      : '';
  // Dropped if it echoes the token or a key from the user data.
  const safe =
    text && !text.includes(token) && !text.includes('PRIVATE KEY')
      ? `: ${text}`
      : '';
  const id = typeof code === 'string' && /^[a-z_]{1,64}$/.test(code);
  return new ProviderError(
    `${name} refused ${what}${safe} (HTTP ${status}${id ? `, ${code as string}` : ''})`,
  );
}

/** A provider's answer must be 2xx: its body, else the refusal. */
export function expectOk(
  name: string,
  what: string,
  answer: Answer,
  read: ErrorReader,
  token: string,
): Record<string, unknown> {
  if (answer.status >= 200 && answer.status < 300) return answer.body;
  throw refusal(name, what, answer, read, token);
}

/** Cheapest first, then by name; sizes without a price last. */
export const byPrice = (a: Size, b: Size) =>
  (a.monthlyPrice ?? Infinity) - (b.monthlyPrice ?? Infinity) ||
  a.name.localeCompare(b.name);

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
