import { expiringSoon, shouldWarn } from './certificate-probe.js';
import {
  addProblem,
  domainNames,
  domainsVars,
  inDomainOrder,
  ownDomain,
  planDomainChange,
} from './domain-rules.js';
import { reportedDomains } from './domains-store.js';

describe('domain rules', () => {
  it('allows 20 domains, the main one included', () => {
    expect(addProblem(19)).toBeNull();
    expect(addProblem(20)).toBe(
      'An instance has at most 20 domains: remove one first',
    );
  });

  it('keeps one main domain, which never redirects', () => {
    const main = { main: true, redirect: false };
    const other = { main: false, redirect: true };
    expect(planDomainChange(main, { main: false })).toEqual({
      problem:
        'An instance always has a main domain: make another domain main instead',
    });
    expect(planDomainChange(main, { redirect: true })).toEqual({
      problem:
        "The main domain can't redirect: the other domains redirect to it",
    });
    expect(planDomainChange(other, { main: true, redirect: true })).toEqual({
      problem:
        "The main domain can't redirect: the other domains redirect to it",
    });
    // Becoming main, a redirecting domain serves.
    expect(planDomainChange(other, { main: true })).toEqual({
      change: { main: true, redirect: false },
    });
    expect(planDomainChange(other, { redirect: false })).toEqual({
      change: { redirect: false },
    });
    // Nothing to change.
    expect(planDomainChange(main, { main: true, redirect: false })).toEqual({
      change: {},
    });
    expect(planDomainChange(other, { main: false })).toEqual({ change: {} });
  });

  it("keeps the instance's own domain null for <name>.<base domain>", () => {
    expect(ownDomain('shop.zill.test', 'shop', 'zill.test')).toBeNull();
    expect(ownDomain('www.acme.test', 'shop', 'zill.test')).toBe(
      'www.acme.test',
    );
    expect(ownDomain('shop.zill.test', 'shop', null)).toBe('shop.zill.test');
  });

  it('lists main first, then in the order they were added', () => {
    const at = (s: number) => new Date(1_800_000_000_000 + s * 1000);
    const sorted = inDomainOrder([
      { name: 'b.test', main: false, createdAt: at(2) },
      { name: 'a.test', main: false, createdAt: at(2) },
      { name: 'c.test', main: false, createdAt: at(1) },
      { name: 'z.test', main: true, createdAt: at(3) },
    ]);
    expect(sorted.map((d) => d.name)).toEqual([
      'z.test',
      'c.test',
      'a.test',
      'b.test',
    ]);
  });

  it('always gives playbooks the main domain, serving', () => {
    expect(
      domainsVars('shop.zill.test', [
        { name: 'shop.zill.test', main: true, redirect: false },
        { name: 'www.acme.test', main: false, redirect: true },
      ]),
    ).toEqual({
      zill_hostname: 'shop.zill.test',
      zill_domains: [
        { name: 'shop.zill.test', redirect: false },
        { name: 'www.acme.test', redirect: true },
      ],
    });
    // No rows yet: the host name alone.
    expect(domainsVars('shop.zill.test', [])).toEqual({
      zill_hostname: 'shop.zill.test',
      zill_domains: [{ name: 'shop.zill.test', redirect: false }],
    });
    expect(domainNames('shop.zill.test', [])).toEqual(['shop.zill.test']);
  });

  it("gives each domain its challenge when the run has them, http when it doesn't say", () => {
    const domains = [
      { name: 'shop.zill.test', main: true, redirect: false },
      { name: 'www.cf.zill.test', main: false, redirect: true },
    ];
    expect(
      domainsVars('shop.zill.test', domains, {
        'www.cf.zill.test': 'cloudflare',
      }).zill_domains,
    ).toEqual([
      { name: 'shop.zill.test', redirect: false, challenge: 'http' },
      { name: 'www.cf.zill.test', redirect: true, challenge: 'cloudflare' },
    ]);
    expect(domainNames('shop.zill.test', domains)).toEqual([
      'shop.zill.test',
      'www.cf.zill.test',
    ]);
  });

  it("reads a result's domains defensively", () => {
    expect(
      reportedDomains([
        {
          name: 'a.test',
          certificate: 'issued',
          expires_at: '2027-03-01T00:00:00Z',
          error: null,
        },
        { name: 'b.test', certificate: 'failed', error: 'NX\u0000DOMAIN' },
        { name: 'c.test', certificate: 'odd' },
        null,
        { certificate: 'none' },
      ]),
    ).toEqual([
      {
        name: 'a.test',
        certificate: 'issued',
        expiresAt: new Date('2027-03-01T00:00:00Z'),
        error: null,
      },
      {
        name: 'b.test',
        certificate: 'failed',
        expiresAt: null,
        error: 'NXDOMAIN',
      },
    ]);
    expect(reportedDomains('nope')).toEqual([]);
  });
});

describe('the expiry probe', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  const inDays = (days: number) =>
    new Date(now.getTime() + days * 24 * 60 * 60_000);

  it('warns with fewer than 14 days left', () => {
    expect(expiringSoon(inDays(13.9), now)).toBe(true);
    expect(expiringSoon(inDays(-1), now)).toBe(true);
    expect(expiringSoon(inDays(14), now)).toBe(false);
    expect(expiringSoon(inDays(60), now)).toBe(false);
  });

  it('warns once per domain, until its expiry moves later', () => {
    const expiry = inDays(10);
    expect(shouldWarn(expiry, null, now)).toBe(true);
    expect(shouldWarn(expiry, expiry, now)).toBe(false);
    // The next day, still the same certificate.
    expect(shouldWarn(expiry, expiry, inDays(1))).toBe(false);
    // Renewed, then failing again: a later expiry warns again.
    expect(shouldWarn(inDays(12), expiry, now)).toBe(true);
    // Renewed fine: no warning, whatever was warned before.
    expect(shouldWarn(inDays(89), expiry, now)).toBe(false);
  });
});
