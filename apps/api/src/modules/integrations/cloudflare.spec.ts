import {
  CloudflareError,
  listZones,
  NO_ANSWER,
  REFUSED,
  verifyToken,
  zoneOf,
} from './cloudflare.js';

// No network: a fake fetch stands in for Cloudflare's API.
const TOKEN = 'a-test-token-that-must-never-show';
const BASE = 'http://cloudflare.invalid/client/v4';

interface Sent {
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal | null | undefined;
}

/** A fetch that answers each call with the next reply, and records what was sent. */
function fakeFetch(...replies: (() => Response | Promise<Response>)[]) {
  const sent: Sent[] = [];
  const send = (async (url: string, init?: RequestInit) => {
    sent.push({
      url,
      headers: init?.headers as Record<string, string>,
      signal: init?.signal,
    });
    const reply = replies.shift();
    if (!reply) throw new Error('no more replies');
    return reply();
  }) as unknown as typeof fetch;
  return { sent, options: { baseUrl: BASE, fetch: send } };
}

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const zonesPage = (names: string[], page: number, totalPages: number) =>
  json(200, {
    success: true,
    errors: [],
    result: names.map((name, i) => ({ id: `z${page}${i}`, name })),
    result_info: { page, per_page: 50, total_pages: totalPages },
  });
const invalid = json(401, {
  success: false,
  errors: [{ code: 1000, message: 'Invalid API Token' }],
  result: null,
});

/** The error a call rejects with; fails the test if it resolves. */
async function failure(promise: Promise<unknown>): Promise<CloudflareError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CloudflareError);
  expect(String((error as Error).message)).not.toContain(TOKEN);
  expect(String((error as Error).stack)).not.toContain(TOKEN);
  return error as CloudflareError;
}

describe('zoneOf', () => {
  const zones = ['acme.com', 'shop.acme.com', 'cf.zill.test'];

  it('matches a zone itself, or a name ending in .<zone>, the longest first', () => {
    expect(zoneOf('acme.com', zones)).toBe('acme.com');
    expect(zoneOf('www.acme.com', zones)).toBe('acme.com');
    expect(zoneOf('shop.acme.com', zones)).toBe('shop.acme.com');
    expect(zoneOf('www.shop.acme.com', zones)).toBe('shop.acme.com');
    expect(zoneOf('www.cf.zill.test', zones)).toBe('cf.zill.test');
    expect(zoneOf('WWW.CF.ZILL.TEST', zones)).toBe('cf.zill.test');
  });

  it('never matches part of a label, or nothing', () => {
    expect(zoneOf('notacme.com', zones)).toBeNull();
    expect(zoneOf('acme.com.evil.test', zones)).toBeNull();
    expect(zoneOf('zill.test', zones)).toBeNull();
    expect(zoneOf('www.acme.com', [])).toBeNull();
  });
});

describe("Cloudflare's API", () => {
  it('verifies the token with a Bearer header and a 10 s timeout', async () => {
    const { sent, options } = fakeFetch(
      json(200, { success: true, result: { id: 'x', status: 'active' } }),
    );
    await verifyToken(TOKEN, options);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(`${BASE}/user/tokens/verify`);
    expect(sent[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(sent[0].signal).toBeInstanceOf(AbortSignal);
  });

  it('lists every page of zones, 50 a page, lower-case and sorted', async () => {
    const { sent, options } = fakeFetch(
      zonesPage(['B.example', 'a.example'], 1, 3),
      zonesPage(['c.example'], 2, 3),
      zonesPage([], 3, 3),
    );
    expect(await listZones(TOKEN, options)).toEqual([
      'a.example',
      'b.example',
      'c.example',
    ]);
    expect(sent.map((s) => s.url)).toEqual([
      `${BASE}/zones?page=1&per_page=50`,
      `${BASE}/zones?page=2&per_page=50`,
      `${BASE}/zones?page=3&per_page=50`,
    ]);
    expect(
      sent.every((s) => s.headers.Authorization === `Bearer ${TOKEN}`),
    ).toBe(true);
  });

  it('says "Cloudflare refused the token" for a 4xx, success false, or a token that is not active', async () => {
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(invalid).options))).message,
    ).toBe(REFUSED);
    expect(
      (await failure(listZones(TOKEN, fakeFetch(invalid).options))).message,
    ).toBe(REFUSED);
    const bad = json(400, { success: false, errors: [{ code: 6003 }] });
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(bad).options))).message,
    ).toBe(REFUSED);
    const refused200 = json(200, { success: false, result: null });
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(refused200).options)))
        .message,
    ).toBe(REFUSED);
    const disabled = json(200, {
      success: true,
      result: { status: 'disabled' },
    });
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(disabled).options))).message,
    ).toBe(REFUSED);
    // Error codes never decide: a 200 with success true and an error code passes.
    const odd = json(200, {
      success: true,
      errors: [{ code: 1000 }],
      result: { status: 'active' },
    });
    await verifyToken(TOKEN, fakeFetch(odd).options);
  });

  it('says "Cloudflare didn\'t answer" when the call fails, without its message', async () => {
    const leaky = () => {
      throw new TypeError(`fetch failed: Authorization: Bearer ${TOKEN}`);
    };
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(leaky).options))).message,
    ).toBe(NO_ANSWER);
    expect(
      (await failure(listZones(TOKEN, fakeFetch(leaky).options))).message,
    ).toBe(NO_ANSWER);
  });

  it('gives up after the timeout', async () => {
    let signal: AbortSignal | null | undefined;
    // Never answers: only the signal ends it.
    const hangs = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        signal = init?.signal;
        signal?.addEventListener('abort', () => reject(signal?.reason));
      })) as unknown as typeof fetch;
    const call = verifyToken(TOKEN, {
      baseUrl: BASE,
      fetch: hangs,
      timeoutMs: 50,
    });
    expect((await failure(call)).message).toBe(NO_ANSWER);
    expect(signal?.aborted).toBe(true);
  });

  it('names a rate limit, a server error and an answer it cannot read', async () => {
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(json(429, {})).options)))
        .message,
    ).toBe('Cloudflare is limiting requests: try again in a few minutes');
    expect(
      (await failure(listZones(TOKEN, fakeFetch(json(503, {})).options)))
        .message,
    ).toBe('Cloudflare answered with HTTP 503');
    const html = () => new Response('<html>oops</html>', { status: 200 });
    expect(
      (await failure(verifyToken(TOKEN, fakeFetch(html).options))).message,
    ).toBe("Cloudflare's answer wasn't understood");
    const noList = json(200, { success: true, result: null });
    expect(
      (await failure(listZones(TOKEN, fakeFetch(noList).options))).message,
    ).toBe("Cloudflare's answer wasn't understood");
  });
});
