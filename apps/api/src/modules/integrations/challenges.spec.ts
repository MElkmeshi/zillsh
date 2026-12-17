import type { DataSource } from 'typeorm';
import type { SecretBox } from '../secrets/secret-box.js';
import { DomainChallenges } from './challenges.js';
import { type CloudflareApi, CloudflareError, REFUSED } from './cloudflare.js';

// No database, no network: fakes for the stored integration, the secret box
// and Cloudflare's API.
const TOKEN = 'a-test-token-that-must-never-show';
const TEAM = { id: 'team-1', tls: 'letsencrypt' as const };
const NAMES = [
  'shop.zill.test',
  'www.cf.zill.test',
  'cf.zill.test',
  'a.b.test',
];

function challengesWith({
  stored = true,
  zones = async (): Promise<string[]> => ['cf.zill.test', 'b.test'],
} = {}) {
  const asked: string[] = [];
  const dataSource = {
    manager: {
      findOneBy: async (_entity: unknown, where: unknown) => {
        asked.push(JSON.stringify(where));
        return stored ? { token: 'encrypted' } : null;
      },
    },
  } as unknown as DataSource;
  const secrets = {
    decrypt: (value: string) => (value === 'encrypted' ? TOKEN : ''),
  } as unknown as SecretBox;
  const listed: string[] = [];
  const cloudflare = {
    listZones: (token: string) => {
      listed.push(token);
      return zones();
    },
  } as unknown as CloudflareApi;
  return {
    service: new DomainChallenges(dataSource, secrets, cloudflare),
    asked,
    listed,
  };
}

describe('the challenge of each domain in a run', () => {
  it('proves the domains in the token’s zones through Cloudflare, and passes the token', async () => {
    const { service, asked, listed } = challengesWith();
    const log: string[] = [];
    expect(await service.forRun(TEAM, NAMES, (l) => log.push(l))).toEqual({
      challenges: {
        'shop.zill.test': 'http',
        'www.cf.zill.test': 'cloudflare',
        'cf.zill.test': 'cloudflare',
        'a.b.test': 'cloudflare',
      },
      token: TOKEN,
    });
    expect(asked).toEqual([
      JSON.stringify({ teamId: 'team-1', kind: 'cloudflare' }),
    ]);
    expect(listed).toEqual([TOKEN]);
    expect(log).toEqual([
      "Zillsh: proven through Cloudflare's DNS: www.cf.zill.test, cf.zill.test, a.b.test.",
    ]);
  });

  it('passes no token when no domain is in its zones', async () => {
    const { service } = challengesWith({ zones: async () => ['other.test'] });
    const log: string[] = [];
    expect(
      await service.forRun(TEAM, ['shop.zill.test'], (l) => log.push(l)),
    ).toEqual({ challenges: { 'shop.zill.test': 'http' }, token: null });
    expect(log).toEqual([]);
  });

  it('is http for every domain without a token, or without Let’s Encrypt, and asks Cloudflare nothing', async () => {
    const none = challengesWith({ stored: false });
    expect(await none.service.forRun(TEAM, NAMES, () => undefined)).toEqual({
      challenges: Object.fromEntries(NAMES.map((n) => [n, 'http'])),
      token: null,
    });
    expect(none.listed).toEqual([]);
    const noTls = challengesWith();
    expect(
      await noTls.service.forRun(
        { ...TEAM, tls: 'none' },
        NAMES,
        () => undefined,
      ),
    ).toMatchObject({ token: null });
    expect(noTls.asked).toEqual([]);
    expect(noTls.listed).toEqual([]);
  });

  it('falls back to http when the zones can’t be listed, and the log says why without the token', async () => {
    for (const [error, why] of [
      [new CloudflareError(REFUSED), REFUSED],
      [
        new Error(`socket hang up, Bearer ${TOKEN}`),
        "Cloudflare didn't answer",
      ],
    ] as const) {
      const { service } = challengesWith({
        zones: () => Promise.reject(error),
      });
      const log: string[] = [];
      expect(await service.forRun(TEAM, NAMES, (l) => log.push(l))).toEqual({
        challenges: Object.fromEntries(NAMES.map((n) => [n, 'http'])),
        token: null,
      });
      expect(log).toEqual([
        `Zillsh: the Cloudflare token's zones could not be listed (${why}), so every domain is proven over HTTP in this run.`,
      ]);
      expect(log.join('\n')).not.toContain(TOKEN);
    }
  });
});
