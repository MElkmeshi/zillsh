import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createTlsServer } from 'node:tls';
import {
  CHECK_PATH,
  checkDomain,
  readCertificateExpiry,
} from './domain-check.js';

const ID = 'k3x9m2pa';
const NAME = 'www.acme.test';
const local = async () => ['127.0.0.1'];

function listen(server: Server | ReturnType<typeof createTlsServer>) {
  return new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve((server.address() as AddressInfo).port),
    ),
  );
}

describe('Check DNS', () => {
  let answer: (path: string, host: string) => [number, string] | null;
  let server: Server;
  let port: number;
  const check = (over: Partial<Parameters<typeof checkDomain>[2]> = {}) =>
    checkDomain(NAME, ID, {
      production: false,
      resolve: local,
      port,
      ...over,
    });

  beforeAll(async () => {
    server = createServer((req, res) => {
      const reply = answer(req.url ?? '', req.headers.host ?? '');
      if (!reply) return; // never answers
      res.writeHead(reply[0], {
        'Content-Type': 'text/plain',
        Location: 'https://elsewhere.test/',
      });
      res.end(reply[1]);
    });
    port = await listen(server);
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("is points_here when the domain answers with the instance's id", async () => {
    let asked = '';
    answer = (path, host) => {
      asked = `${host}${path}`;
      return [200, `${ID}\n`];
    };
    expect(await check()).toEqual({
      result: 'points_here',
      addresses: ['127.0.0.1'],
      message: null,
    });
    expect(asked).toBe(`${NAME}:${port}${CHECK_PATH}`);
  });

  it('is elsewhere when another site or instance answers, and follows no redirect', async () => {
    answer = () => [404, 'Not found'];
    expect(await check()).toEqual({
      result: 'elsewhere',
      addresses: ['127.0.0.1'],
      message: 'Another site answers at this domain (HTTP 404).',
    });
    answer = () => [301, ''];
    expect((await check()).message).toBe(
      'Another site answers at this domain (HTTP 301).',
    );
    answer = () => [200, 'zz9x8y7w'];
    expect(await check()).toMatchObject({
      result: 'elsewhere',
      message: 'Another Zillsh instance answers at this domain.',
    });
  });

  it('is not_found when DNS has no address for it', async () => {
    const nxdomain = Object.assign(new Error('queryA ENOTFOUND'), {
      code: 'ENOTFOUND',
    });
    expect(await check({ resolve: () => Promise.reject(nxdomain) })).toEqual({
      result: 'not_found',
      addresses: [],
      message: null,
    });
    expect(await check({ resolve: async () => [] })).toMatchObject({
      result: 'not_found',
    });
  });

  it('is private in production for a private address, without connecting', async () => {
    let connected = false;
    answer = () => {
      connected = true;
      return [200, ID];
    };
    expect(await check({ production: true })).toEqual({
      result: 'private',
      addresses: [],
      message: "It points at a private address, which Zillsh doesn't check.",
    });
    expect(connected).toBe(false);
    // Any one private address is enough.
    expect(
      await check({
        production: true,
        resolve: async () => ['203.0.113.5', '10.0.0.2'],
      }),
    ).toMatchObject({ result: 'private' });
  });

  it('is error, in one plain line, when nothing answers', async () => {
    const closed = createServer();
    const free = await listen(closed);
    await new Promise((resolve) => closed.close(resolve));
    expect(await check({ port: free })).toEqual({
      result: 'error',
      addresses: ['127.0.0.1'],
      message: `127.0.0.1 refused the connection on port ${free}.`,
    });

    answer = () => null;
    expect(await check({ timeoutMs: 300 })).toEqual({
      result: 'error',
      addresses: ['127.0.0.1'],
      message: `No answer on port ${port} in 0.3 seconds.`,
    });

    const servfail = Object.assign(new Error('queryA ESERVFAIL'), {
      code: 'ESERVFAIL',
    });
    expect(await check({ resolve: () => Promise.reject(servfail) })).toEqual({
      result: 'error',
      addresses: [],
      message: "DNS didn't answer for this domain. Try again later.",
    });
  });

  it('connects to an IPv4 address first', async () => {
    answer = () => [200, ID];
    expect(await check({ resolve: async () => ['::1', '127.0.0.1'] })).toEqual({
      result: 'points_here',
      addresses: ['::1', '127.0.0.1'],
      message: null,
    });
  });
});

describe('the expiry probe', () => {
  let dir: string;
  let server: ReturnType<typeof createTlsServer>;
  let port: number;
  let notAfter: Date;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'zillsh-probe-'));
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'cert.pem');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-keyout',
        key,
        '-out',
        cert,
        '-days',
        '30',
        '-subj',
        `/CN=${NAME}`,
        '-addext',
        `subjectAltName=DNS:${NAME}`,
      ],
      { stdio: 'pipe' },
    );
    const enddate = execFileSync('openssl', [
      'x509',
      '-in',
      cert,
      '-noout',
      '-enddate',
    ])
      .toString()
      .trim()
      .replace('notAfter=', '');
    notAfter = new Date(enddate);
    server = createTlsServer({
      key: readFileSync(key),
      cert: readFileSync(cert),
    });
    port = await listen(server);
  });
  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads the expiry of the certificate the domain serves, trusted or not', async () => {
    const expiry = await readCertificateExpiry(NAME, {
      production: false,
      resolve: local,
      port,
    });
    expect(expiry.getTime()).toBe(notAfter.getTime());
  });

  it("refuses another name's certificate", async () => {
    await expect(
      readCertificateExpiry('shop.acme.test', {
        production: false,
        resolve: local,
        port,
      }),
    ).rejects.toThrow('The certificate is for another name');
  });

  it('follows delivery’s address rules in production', async () => {
    await expect(
      readCertificateExpiry(NAME, { production: true, resolve: local, port }),
    ).rejects.toThrow(/private/i);
  });
});
