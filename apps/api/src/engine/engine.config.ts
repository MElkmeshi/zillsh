// The engine's environment, validated once at startup.
// Variables are listed in this folder's AGENTS.md, section Configuration.
import { isAbsolute } from 'node:path';

export interface EngineConfig {
  redis: {
    host: string;
    port: number;
    username?: string;
    password?: string;
    db: number;
  };
  ansibleDir: string;
  playbookTimeoutMs: number;
  /** Where Odoo's code is cloned from in place of GitHub: zill_odoo_repo. */
  odooSourceUrl?: string;
  /** A base URL in place of https://github.com for release files: zill_release_mirror. */
  releaseMirror?: string;
  /** A package index in place of PyPI, for the builds of instances in a cluster. */
  packageIndexUrl?: string;
}

// What the playbooks accept for the two mirrors (playbook contract): no user name or
// password, which would reach the server's command lines, no query or fragment, and
// for the release mirror no final slash, which the engine drops.
const ODOO_SOURCE_URL = /^(https?|git):\/\/[^\s/?#@]+(\/[^\s?#@]*)?$/;
const RELEASE_MIRROR = /^https?:\/\/[^\s/?#@]+(\/[^\s?#@]*[^\s?#@/])?$/;
const PACKAGE_INDEX = /^https?:\/\/[^\s/?#@]+(\/[^\s?#@]*)?$/;

/**
 * Whether this process runs job processors and the startup sweep. Off in
 * tests, so test processes never take each other's jobs. Read when the app
 * module is defined; loadEngineConfig() validates the value at startup.
 */
export const workersEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  env.ZILL_ENGINE_WORKERS !== 'false';

export function loadEngineConfig(
  env: NodeJS.ProcessEnv = process.env,
): EngineConfig {
  const errors: string[] = [];

  // Never echo REDIS_URL: it may hold a password.
  let redis: EngineConfig['redis'] | undefined;
  if (!env.REDIS_URL) errors.push('REDIS_URL is required');
  else {
    const url = URL.canParse(env.REDIS_URL)
      ? new URL(env.REDIS_URL)
      : undefined;
    if (url?.protocol !== 'redis:')
      errors.push('REDIS_URL must be a redis:// URL');
    else
      redis = {
        host: url.hostname,
        port: Number(url.port || 6379),
        username: decodeURIComponent(url.username) || undefined,
        password: decodeURIComponent(url.password) || undefined,
        db: Number(url.pathname.slice(1) || 0),
      };
  }

  const ansibleDir = env.ZILL_ANSIBLE_DIR ?? '';
  if (!isAbsolute(ansibleDir))
    errors.push('ZILL_ANSIBLE_DIR must be an absolute path');

  const timeout = Number(env.ZILL_PLAYBOOK_TIMEOUT || 3600);
  if (!Number.isInteger(timeout) || timeout < 1)
    errors.push('ZILL_PLAYBOOK_TIMEOUT must be a whole number of seconds');

  const workers = env.ZILL_ENGINE_WORKERS;
  if (workers !== undefined && workers !== 'true' && workers !== 'false')
    errors.push('ZILL_ENGINE_WORKERS must be true or false');

  // Optional mirrors, unset in production; empty is unset. Never echoed: an
  // invalid URL may hold a password.
  const odooSourceUrl = env.ZILL_ODOO_SOURCE_URL || undefined;
  if (odooSourceUrl && !isUrl(odooSourceUrl, ODOO_SOURCE_URL))
    errors.push(
      'ZILL_ODOO_SOURCE_URL must be an https://, http:// or git:// URL without a user name, password, query or fragment',
    );
  const releaseMirror = env.ZILL_RELEASE_MIRROR
    ? env.ZILL_RELEASE_MIRROR.replace(/\/+$/, '')
    : undefined;
  if (releaseMirror !== undefined && !isUrl(releaseMirror, RELEASE_MIRROR))
    errors.push(
      'ZILL_RELEASE_MIRROR must be an https:// or http:// URL without a user name, password, query or fragment',
    );

  const packageIndexUrl = env.ZILL_PACKAGE_INDEX_URL || undefined;
  if (packageIndexUrl && !isUrl(packageIndexUrl, PACKAGE_INDEX))
    errors.push(
      'ZILL_PACKAGE_INDEX_URL must be an https:// or http:// URL without a user name, password, query or fragment',
    );

  if (errors.length || !redis)
    throw new Error(`Invalid configuration: ${errors.join('; ')}`);
  return {
    redis,
    ansibleDir,
    playbookTimeoutMs: timeout * 1000,
    odooSourceUrl,
    releaseMirror,
    packageIndexUrl,
  };
}

const isUrl = (value: string, rule: RegExp) =>
  rule.test(value) && URL.canParse(value);
