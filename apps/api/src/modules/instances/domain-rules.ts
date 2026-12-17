// The rules of an instance's domains that need no database (decision 0009).
// Each returns a message to show, or the change to make.
import type { Challenge } from './entities.js';
import { defaultHostname } from './rules.js';

/** At most this many domains per instance, the main one included. */
export const MAX_DOMAINS = 20;

export function addProblem(count: number): string | null {
  return count >= MAX_DOMAINS
    ? `An instance has at most ${MAX_DOMAINS} domains: remove one first`
    : null;
}

/** Main first, then in the order they were added: the list's order, and zill_domains's. */
export function inDomainOrder<
  T extends { main: boolean; createdAt: Date; name: string },
>(domains: T[]): T[] {
  return [...domains].sort(
    (a, b) =>
      Number(b.main) - Number(a.main) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.name.localeCompare(b.name),
  );
}

export interface DomainChange {
  /** Becomes the main domain: the former one stays, serving. */
  main?: true;
  redirect?: boolean;
}

/**
 * What PATCH {main?, redirect?} does to a domain: the fields that change
 * (none: nothing to do), or why it is refused. The main domain always serves,
 * so making a redirecting domain main makes it serve.
 */
export function planDomainChange(
  domain: { main: boolean; redirect: boolean },
  input: { main?: boolean; redirect?: boolean },
): { change: DomainChange } | { problem: string } {
  if (input.main === false && domain.main)
    return {
      problem:
        'An instance always has a main domain: make another domain main instead',
    };
  const becomesMain = input.main === true && !domain.main;
  if (input.redirect === true && (domain.main || becomesMain))
    return {
      problem:
        "The main domain can't redirect: the other domains redirect to it",
    };
  const change: DomainChange = {};
  if (becomesMain) change.main = true;
  const redirect = becomesMain ? false : (input.redirect ?? domain.redirect);
  if (redirect !== domain.redirect) change.redirect = redirect;
  return { change };
}

/** The instance's `domain`: its main domain, or null when that is the default host name. */
export const ownDomain = (
  mainDomain: string,
  instanceName: string,
  baseDomain: string | null,
) =>
  baseDomain && mainDomain === defaultHostname(instanceName, baseDomain)
    ? null
    : mainDomain;

/**
 * zill_hostname and zill_domains for a playbook: the main domain is always in
 * the list, serving. With `challenges` (domains runs and updates), each item
 * has its `challenge`, `http` when not given; without, none, which is `http`.
 */
export function domainsVars(
  hostname: string,
  domains: { name: string; main: boolean; redirect: boolean }[],
  challenges?: Record<string, Challenge>,
) {
  const main = domains.find((d) => d.main)?.name ?? hostname;
  const list: { name: string; redirect: boolean; challenge?: Challenge }[] =
    domains.map((d) => ({
      name: d.name,
      redirect: d.name === main ? false : d.redirect,
    }));
  if (!list.some((d) => d.name === main))
    list.unshift({ name: main, redirect: false });
  if (challenges)
    for (const d of list) d.challenge = challenges[d.name] ?? 'http';
  return { zill_hostname: main, zill_domains: list };
}

/** The names domainsVars lists: the main domain first when it isn't among them. */
export const domainNames = (
  hostname: string,
  domains: { name: string; main: boolean; redirect: boolean }[],
) => domainsVars(hostname, domains).zill_domains.map((d) => d.name);
