// Zillsh's releases, for the update check (decision 0012, M20 point 3): the
// vX.Y.Z tags of its repository, read as `git ls-remote` reads them, from
// git's smart HTTP ref advertisement, `<url>/info/refs?service=git-upload-pack`.
// The API's image has no git. The request is a plain GET with git's generic
// User-Agent: it carries nothing about the install, only the URL's own
// credentials when it has them, as git would send them.
//
// The reply is a run of pkt-lines: four hex digits giving the line's length,
// those four included, then the line; `0000` is a flush. First a
// `# service=git-upload-pack` line and a flush, then one line per ref,
// `<object id> <name>`, the first with the server's capabilities after a NUL,
// and a flush. An annotated tag also has a peeled line, `<name>^{}`.

/** A release: SemVer's X.Y.Z with a v, no leading zeros, no pre-release or build. */
const RELEASE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const REF_LINE = /^(?:[0-9a-f]{40}|[0-9a-f]{64}) (\S+)$/;
const TAGS = 'refs/tags/';
const ADVERTISEMENT = 'application/x-git-upload-pack-advertisement';

/** How long a check may take, the reply included. */
export const CHECK_TIMEOUT_MS = 30_000;
/** The most of a reply read: a repository with every pull request's refs stays well under. */
export const MAX_REPLY_BYTES = 8 * 1024 * 1024;

/** Why a check failed, in words safe to log: never the URL or the server's own. */
export class ReleaseCheckError extends Error {
  override name = 'ReleaseCheckError';
}

export const isRelease = (tag: string) => RELEASE.test(tag);

/**
 * Orders two releases by SemVer: negative when a is older, positive when
 * newer. Without leading zeros, a longer number is a bigger one, so numbers
 * of any size compare exactly.
 */
export function compareReleases(a: string, b: string): number {
  const x = RELEASE.exec(a);
  const y = RELEASE.exec(b);
  if (!x || !y) throw new Error('Not a release');
  for (let i = 1; i <= 3; i++) {
    const order =
      x[i].length - y[i].length || (x[i] < y[i] ? -1 : x[i] > y[i] ? 1 : 0);
    if (order) return order;
  }
  return 0;
}

/** Whether `a` is a release newer than `b`; false when either isn't a release. */
export const isNewer = (a: string, b: string) =>
  isRelease(a) && isRelease(b) && compareReleases(a, b) > 0;

/** The newest of these releases, or null when there are none. */
export const newestRelease = (tags: string[]): string | null =>
  tags.reduce<string | null>(
    (newest, tag) =>
      newest === null || compareReleases(tag, newest) > 0 ? tag : newest,
    null,
  );

/**
 * The release tags a smart HTTP ref advertisement lists, in its order.
 * Peeled lines, branches and tags that aren't vX.Y.Z are left out.
 */
export function releaseTags(reply: Buffer): string[] {
  const tags: string[] = [];
  let header = true;
  let at = 0;
  while (reply.length - at >= 4) {
    const hex = reply.toString('latin1', at, at + 4);
    if (!/^[0-9a-f]{4}$/i.test(hex))
      throw new ReleaseCheckError('the reply is not a ref advertisement');
    const size = Number.parseInt(hex, 16);
    if (size === 0) {
      // The flush after the service line, then the one that ends the refs.
      if (!header) return tags;
      header = false;
      at += 4;
      continue;
    }
    if (size <= 4)
      throw new ReleaseCheckError('the reply is not a ref advertisement');
    if (reply.length - at < size) break;
    const line = reply.toString('utf8', at + 4, at + size).replace(/\n$/, '');
    at += size;
    if (line.startsWith('ERR '))
      throw new ReleaseCheckError('the git server refused the request');
    if (header) {
      if (line !== '# service=git-upload-pack')
        throw new ReleaseCheckError('the reply is not a ref advertisement');
      continue;
    }
    const name = REF_LINE.exec(line.split('\0', 1)[0])?.[1];
    if (name?.startsWith(TAGS) && isRelease(name.slice(TAGS.length)))
      tags.push(name.slice(TAGS.length));
  }
  throw new ReleaseCheckError('the reply ended early');
}

/** The repository's URL when the check can use it: http:// or https:// only. */
export function checkableUrl(url: string | undefined): URL | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/** The URL as it may be logged: no credentials, query or fragment. */
export const loggableUrl = (url: URL) => `${url.origin}${url.pathname}`;

/** Lists the repository's release tags. Rejects with a ReleaseCheckError, or fetch's own error. */
export async function listReleases(
  repo: URL,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const target = new URL(repo.href);
  target.pathname = `${repo.pathname.replace(/\/+$/, '')}/info/refs`;
  target.search = '?service=git-upload-pack';
  target.hash = '';
  // fetch refuses a URL with credentials: they go in a header, as git sends them.
  target.username = '';
  target.password = '';
  const headers: Record<string, string> = { 'User-Agent': 'git/2.0' };
  if (repo.username || repo.password)
    headers.Authorization = `Basic ${Buffer.from(
      `${decodeURIComponent(repo.username)}:${decodeURIComponent(repo.password)}`,
    ).toString('base64')}`;
  const res = await fetchImpl(target, {
    headers,
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new ReleaseCheckError(`the git server answered ${res.status}`);
  }
  if (!res.headers.get('content-type')?.startsWith(ADVERTISEMENT)) {
    await res.body?.cancel();
    throw new ReleaseCheckError('no git repository answered there');
  }
  return releaseTags(await readCapped(res));
}

async function readCapped(res: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_REPLY_BYTES)
      throw new ReleaseCheckError('the reply is too long');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A failed check's reason, in words safe to log. */
export function failureReason(error: unknown): string {
  if (error instanceof ReleaseCheckError) return error.message;
  if (error instanceof Error && error.name === 'TimeoutError')
    return `no answer in ${CHECK_TIMEOUT_MS / 1000} seconds`;
  // fetch's network errors: "fetch failed", with the system's code as the cause.
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  return typeof code === 'string' && /^[A-Z_]+$/.test(code)
    ? `the git server could not be reached (${code})`
    : 'the git server could not be reached';
}
