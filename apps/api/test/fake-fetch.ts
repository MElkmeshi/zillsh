// A fetch for unit tests of the providers' APIs: no network. Each call gets
// the next reply, and what was sent is recorded.

export interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  redirect: RequestRedirect | undefined;
  signal: AbortSignal | null | undefined;
}

export type Reply = () => Response | Promise<Response>;

export const json =
  (status: number, body?: unknown): Reply =>
  () =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

/** No answer at all, as a timeout or a refused connection. */
export const noAnswer: Reply = () => {
  throw new TypeError('fetch failed');
};

export function fakeFetch(...replies: Reply[]) {
  const sent: Sent[] = [];
  const send = (async (url: string, init?: RequestInit) => {
    sent.push({
      method: init?.method ?? 'GET',
      url,
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      redirect: init?.redirect,
      signal: init?.signal,
    });
    const reply = replies.shift();
    if (!reply) throw new Error('no more replies');
    return reply();
  }) as unknown as typeof fetch;
  return { sent, fetch: send };
}
