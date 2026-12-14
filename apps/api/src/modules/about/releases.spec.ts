import { createHash } from 'node:crypto';
import { ADVERTISEMENT_TYPE, INFO_REFS, pkt } from '../../../test/info-refs.js';
import {
  checkableUrl,
  compareReleases,
  failureReason,
  isNewer,
  isRelease,
  listReleases,
  loggableUrl,
  MAX_REPLY_BYTES,
  newestRelease,
  ReleaseCheckError,
  releaseTags,
} from './releases.js';

describe("Zillsh's releases", () => {
  describe('releaseTags', () => {
    it("is checked against git http-backend's real reply, byte for byte", () => {
      expect(INFO_REFS.length).toBe(1201);
      expect(createHash('sha256').update(INFO_REFS).digest('hex')).toBe(
        'c491617ec55179c693b05d8b0f380d8553385979919612c1e2bf25a37c60174e',
      );
    });

    it('lists the vX.Y.Z tags once each, without peeled lines, branches, pre-releases or other tags', () => {
      expect(releaseTags(INFO_REFS)).toEqual([
        'v0.10.0',
        'v0.11.0',
        'v0.2.0',
        'v0.9.0',
      ]);
      expect(newestRelease(releaseTags(INFO_REFS))).toBe('v0.11.0');
    });

    it('reads SHA-256 object ids, an empty repository, and a repository without releases', () => {
      const reply = (...lines: string[]) =>
        Buffer.from(
          pkt('# service=git-upload-pack\n') +
            '0000' +
            lines.map((line) => pkt(line)).join('') +
            '0000',
        );
      expect(
        releaseTags(
          reply(
            `${'b'.repeat(64)} HEAD\0object-format=sha256\n`,
            `${'c'.repeat(64)} refs/tags/v1.2.3\n`,
          ),
        ),
      ).toEqual(['v1.2.3']);
      const empty = reply(`${'0'.repeat(40)} capabilities^{}\0agent=git/2\n`);
      expect(releaseTags(empty)).toEqual([]);
      expect(newestRelease(releaseTags(empty))).toBeNull();
      expect(
        releaseTags(reply(`${'a'.repeat(40)} refs/heads/main\0agent=git/2\n`)),
      ).toEqual([]);
    });

    it("refuses what isn't a whole advertisement", () => {
      const refused = (text: string | Buffer, message: string) =>
        expect(() => releaseTags(Buffer.from(text))).toThrow(
          new ReleaseCheckError(message),
        );
      const notOne = 'the reply is not a ref advertisement';
      refused('<!doctype html><html></html>', notOne);
      // The refs, without smart HTTP's service line first.
      refused(INFO_REFS.subarray(34), notOne);
      refused(pkt('# service=git-receive-pack\n') + '0000', notOne);
      refused('0003', notOne);
      refused(pkt('ERR access denied\n'), 'the git server refused the request');
      refused(INFO_REFS.subarray(0, 600), 'the reply ended early');
      refused(
        INFO_REFS.subarray(0, INFO_REFS.length - 4),
        'the reply ended early',
      );
      refused('', 'the reply ended early');
    });
  });

  describe('SemVer', () => {
    it('takes v and X.Y.Z only, without leading zeros, a pre-release or a build', () => {
      for (const tag of ['v0.1.0', 'v1.0.0', 'v10.20.30', 'v0.0.0'])
        expect(isRelease(tag)).toBe(true);
      for (const tag of [
        '0.1.0',
        'v1.0',
        'v1',
        'v01.0.0',
        'v1.00.0',
        'v1.0.0-rc.1',
        'v1.0.0+build',
        'V1.0.0',
        ' v1.0.0',
        'v1.0.0\n',
      ])
        expect(isRelease(tag)).toBe(false);
    });

    it('orders by major, minor and patch as numbers, of any size', () => {
      expect(compareReleases('v0.10.0', 'v0.9.0')).toBeGreaterThan(0);
      expect(compareReleases('v0.9.0', 'v0.10.0')).toBeLessThan(0);
      expect(compareReleases('v1.0.0', 'v0.99.99')).toBeGreaterThan(0);
      expect(compareReleases('v0.1.10', 'v0.1.9')).toBeGreaterThan(0);
      expect(compareReleases('v0.2.0', 'v0.2.0')).toBe(0);
      expect(
        compareReleases(
          'v12345678901234567891.0.0',
          'v12345678901234567890.0.0',
        ),
      ).toBeGreaterThan(0);
      expect(newestRelease(['v0.9.0', 'v0.10.0', 'v0.2.0'])).toBe('v0.10.0');
      expect(newestRelease([])).toBeNull();
    });

    it("says newer only of two releases, never of what isn't one", () => {
      expect(isNewer('v0.2.0', 'v0.1.0')).toBe(true);
      expect(isNewer('v0.1.0', 'v0.1.0')).toBe(false);
      expect(isNewer('v0.1.0', 'v0.2.0')).toBe(false);
      expect(isNewer('v1.0.0-rc.1', 'v0.1.0')).toBe(false);
      expect(isNewer('v0.2.0', 'v0.1.0-dev')).toBe(false);
    });
  });

  describe('the repository URL', () => {
    it('is checked over http(s) only: a local path, SSH or a file URL gets no check', () => {
      expect(checkableUrl('https://github.com/herawais/zillsh.git')?.href).toBe(
        'https://github.com/herawais/zillsh.git',
      );
      expect(checkableUrl('http://git.example.test/zillsh.git')).not.toBeNull();
      for (const url of [
        undefined,
        '',
        '/srv/zillsh.git',
        'file:///srv/zillsh.git',
        'git@github.com:herawais/zillsh.git',
        'ssh://git@github.com/herawais/zillsh.git',
        'git://mirror/zillsh.git',
      ])
        expect(checkableUrl(url)).toBeNull();
    });

    it('is logged without credentials, query or fragment', () => {
      const url = checkableUrl(
        'https://zillsh:s3cret@git.example.test/zillsh.git?token=x#y',
      );
      expect(url && loggableUrl(url)).toBe(
        'https://git.example.test/zillsh.git',
      );
    });
  });

  describe('listReleases', () => {
    type Sent = { url: string; init?: RequestInit };
    const fakeFetch = (res: () => Response, sent: Sent[] = []): typeof fetch =>
      // listReleases always passes a URL.
      (async (input: URL, init?: RequestInit) => {
        sent.push({ url: input.href, init });
        return res();
      }) as typeof fetch;
    const advertisement = () =>
      new Response(INFO_REFS, {
        headers: { 'Content-Type': ADVERTISEMENT_TYPE },
      });

    it("sends a plain GET for info/refs, with git's generic User-Agent and nothing about the install", async () => {
      const sent: Sent[] = [];
      const url = checkableUrl('https://git.example.test/zillsh.git/');
      expect(
        await listReleases(url as URL, fakeFetch(advertisement, sent)),
      ).toEqual(['v0.10.0', 'v0.11.0', 'v0.2.0', 'v0.9.0']);
      expect(sent).toHaveLength(1);
      expect(sent[0].url).toBe(
        'https://git.example.test/zillsh.git/info/refs?service=git-upload-pack',
      );
      expect(sent[0].init?.method).toBeUndefined(); // GET
      expect(sent[0].init?.body).toBeUndefined();
      expect(sent[0].init?.headers).toEqual({ 'User-Agent': 'git/2.0' });
    });

    it("sends the URL's own credentials as git does, in a header and never in the URL", async () => {
      const sent: Sent[] = [];
      const url = checkableUrl(
        'https://zillsh:p%40ss%3Aword@git.example.test/zillsh.git',
      );
      await listReleases(url as URL, fakeFetch(advertisement, sent));
      expect(sent[0].url).toBe(
        'https://git.example.test/zillsh.git/info/refs?service=git-upload-pack',
      );
      expect(sent[0].init?.headers).toEqual({
        'User-Agent': 'git/2.0',
        Authorization: `Basic ${Buffer.from('zillsh:p@ss:word').toString('base64')}`,
      });
    });

    it("fails, in words safe to log, for an error status, what isn't a git server, or a reply too long", async () => {
      const url = checkableUrl('https://git.example.test/zillsh.git') as URL;
      await expect(
        listReleases(
          url,
          fakeFetch(() => new Response('no', { status: 404 })),
        ),
      ).rejects.toThrow(new ReleaseCheckError('the git server answered 404'));
      await expect(
        listReleases(
          url,
          fakeFetch(
            () =>
              new Response('<html></html>', {
                headers: { 'Content-Type': 'text/html' },
              }),
          ),
        ),
      ).rejects.toThrow(
        new ReleaseCheckError('no git repository answered there'),
      );
      await expect(
        listReleases(
          url,
          fakeFetch(
            () =>
              new Response(Buffer.alloc(MAX_REPLY_BYTES + 1, '0'), {
                headers: { 'Content-Type': ADVERTISEMENT_TYPE },
              }),
          ),
        ),
      ).rejects.toThrow(new ReleaseCheckError('the reply is too long'));
    });

    it("gives a failure's reason without the error's own words", () => {
      expect(
        failureReason(new ReleaseCheckError('the reply ended early')),
      ).toBe('the reply ended early');
      expect(
        failureReason(
          new DOMException('The operation timed out', 'TimeoutError'),
        ),
      ).toBe('no answer in 30 seconds');
      const refused = new TypeError('fetch failed', {
        cause: Object.assign(
          new Error('connect ECONNREFUSED https://zillsh:s3cret@x'),
          { code: 'ECONNREFUSED' },
        ),
      });
      expect(failureReason(refused)).toBe(
        'the git server could not be reached (ECONNREFUSED)',
      );
      expect(failureReason(new Error('https://zillsh:s3cret@x'))).toBe(
        'the git server could not be reached',
      );
    });
  });
});
