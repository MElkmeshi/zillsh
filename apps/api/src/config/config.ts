// The api's environment, validated once at startup.
// The engine reads its own variables in src/engine/engine.config.ts.
import { isIP } from 'node:net';
import { isAbsolute } from 'node:path';
import { HOST as HOST_NAME } from '../engine/ssh/rules.js';

/**
 * The cluster Zillsh runs in, for Odoo instances (decision 0017): what the
 * chart sets with `instances.enabled`.
 */
export interface ClusterConfig {
  /** The instances' namespace (ZILL_CLUSTER_NAMESPACE). */
  namespace: string;
  /** The CloudNativePG Cluster in it (ZILL_CLUSTER_POSTGRES). */
  postgres: string;
  /** The class of the instances' shared volumes (ZILL_CLUSTER_STORAGE_CLASS). */
  storageClass: string;
  /** ZILL_CLUSTER_INGRESS_CLASS. Unset: the cluster's default class. */
  ingressClass?: string;
  /** On every instance's Ingress (ZILL_CLUSTER_INGRESS_ANNOTATIONS, JSON). */
  ingressAnnotations: Record<string, string>;
  /** What instances' pods run (ZILL_CLUSTER_RUNTIME_IMAGE). */
  runtimeImage: string;
  /** KUBECONFIG, in development. Unset, the API uses its pod's own token. */
  kubeconfig?: string;
}

export interface ApiConfig {
  port: number;
  /** The address the API listens on (HOST). Unset: every interface, as Node listens by default. */
  host?: string;
  databaseUrl: string;
  /** NODE_ENV is production: production-only checks apply, such as webhook delivery's. */
  production: boolean;
  /** Session cookies get the Secure flag when ZILL_PUBLIC_URL is https://. */
  secureCookies: boolean;
  /** 32 bytes that encrypt stored secrets (ZILL_SECRET_KEY, base64). */
  secretKey: Buffer;
  /** How people and git providers reach Zillsh, without a trailing slash. */
  publicUrl: string;
  /** How the API reaches the machine it runs on, "This server" (ZILL_THIS_SERVER_HOST). */
  thisServerHost: string;
  /** How often an open event stream re-checks its user's membership. */
  activityRecheckMs: number;
  /** Development and tests only: a setup token that never expires (ZILL_SETUP_TOKEN). */
  setupToken?: string;
  /**
   * How Zillsh is installed (ZILL_MODE), for the About page: compose.prod.yml
   * says docker, a native install's unit native, the Helm chart kubernetes
   * (decision 0016), which turns off updating from the dashboard and "This
   * server". Unset, development.
   */
  mode: InstallMode;
  /**
   * The host updater's folder (ZILL_UPDATE_DIR, decision 0012), where the API
   * writes request.json and reads status.json. Unset: no updater, as in
   * development, or with Docker without the installer.
   */
  updateDir?: string;
  /**
   * Zillsh's repository (ZILL_REPO_URL), whose vX.Y.Z tags are its releases.
   * Never logged or echoed whole: it may hold credentials.
   */
  repoUrl?: string;
  /** False when ZILL_UPDATE_CHECK is off: no daily check for a newer release. */
  updateCheck: boolean;
  /**
   * Cloudflare's API (ZILL_CLOUDFLARE_API_URL, decision 0012 M21), without a
   * trailing slash. Unset: Cloudflare's own. Development points it at the
   * fakeapis service.
   */
  cloudflareApiUrl: string;
  /**
   * Hetzner Cloud's API (ZILL_HETZNER_API_URL, decision 0012 M23), without a
   * trailing slash. Unset: Hetzner's own. Development points it at fakeapis.
   */
  hetznerApiUrl: string;
  /** DigitalOcean's API (ZILL_DIGITALOCEAN_API_URL), as hetznerApiUrl. */
  digitaloceanApiUrl: string;
  /** Unset: Zillsh runs no instances in a cluster. */
  cluster?: ClusterConfig;
}

/** Cloudflare's API, when ZILL_CLOUDFLARE_API_URL is unset. */
export const CLOUDFLARE_API_URL = 'https://api.cloudflare.com/client/v4';
/** Hetzner Cloud's API, when ZILL_HETZNER_API_URL is unset. */
export const HETZNER_API_URL = 'https://api.hetzner.cloud/v1';
/** DigitalOcean's API, when ZILL_DIGITALOCEAN_API_URL is unset. */
export const DIGITALOCEAN_API_URL = 'https://api.digitalocean.com/v2';
/** An http(s) URL without a user name, password, query or fragment. */
const API_URL = /^https?:\/\/[^\s/?#@]+(\/[^\s?#@]*)?$/;

export const INSTALL_MODES = [
  'docker',
  'native',
  'kubernetes',
  'development',
] as const;
export type InstallMode = (typeof INSTALL_MODES)[number];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const errors: string[] = [];

  // Never echo the value: it holds the database password.
  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) errors.push('DATABASE_URL is required');
  else if (!/^postgres(ql)?:\/\//.test(databaseUrl))
    errors.push('DATABASE_URL must be a postgres:// URL');

  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    errors.push('PORT must be a number from 1 to 65535');

  // Unset, the API listens on every interface, as it always has in Docker.
  // A native install sets 127.0.0.1: only the dashboard beside it reaches it.
  const host = env.HOST || undefined;
  if (host && !isIP(host))
    errors.push('HOST must be an IP address, such as 127.0.0.1');

  // Never echo the value: it encrypts every stored secret.
  const secretKey = Buffer.from(env.ZILL_SECRET_KEY ?? '', 'base64');
  if (!env.ZILL_SECRET_KEY) errors.push('ZILL_SECRET_KEY is required');
  else if (secretKey.length !== 32)
    errors.push('ZILL_SECRET_KEY must be 32 bytes, base64-encoded');

  const publicUrl = (env.ZILL_PUBLIC_URL ?? '').replace(/\/+$/, '');
  if (!publicUrl) errors.push('ZILL_PUBLIC_URL is required');
  else if (!/^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(publicUrl))
    errors.push('ZILL_PUBLIC_URL must be an http:// or https:// URL');

  // The address a server added as "This server" gets. Docker mode reaches the
  // host through compose.prod.yml's extra_hosts; a native install sets 127.0.0.1.
  // The same rule as a server's host: the engine refuses anything else.
  const thisServerHost = env.ZILL_THIS_SERVER_HOST ?? 'host.docker.internal';
  if (thisServerHost.length > 253 || !HOST_NAME.test(thisServerHost))
    errors.push('ZILL_THIS_SERVER_HOST must be a host name or IP address');

  const activityRecheckMs = Number(env.ACTIVITY_RECHECK_MS || 60_000);
  if (!Number.isInteger(activityRecheckMs) || activityRecheckMs < 100)
    errors.push(
      'ACTIVITY_RECHECK_MS must be a whole number of milliseconds, at least 100',
    );

  const production = env.NODE_ENV === 'production';
  // Never echo the value: it creates the first account.
  const setupToken = env.ZILL_SETUP_TOKEN || undefined;
  if (setupToken && production)
    errors.push('ZILL_SETUP_TOKEN must not be set when NODE_ENV is production');

  const mode = (env.ZILL_MODE || 'development') as InstallMode;
  if (!INSTALL_MODES.includes(mode))
    errors.push('ZILL_MODE must be docker, native or kubernetes');

  const updateDir = env.ZILL_UPDATE_DIR || undefined;
  if (updateDir && !isAbsolute(updateDir))
    errors.push('ZILL_UPDATE_DIR must be an absolute path');
  // A URL that isn't http(s), such as the installer test's local path, gets no
  // check, and is no error.
  const repoUrl = env.ZILL_REPO_URL || undefined;
  const updateCheck = env.ZILL_UPDATE_CHECK || 'on';
  if (updateCheck !== 'on' && updateCheck !== 'off')
    errors.push('ZILL_UPDATE_CHECK must be on or off');

  // Empty is unset. Never echoed, as every URL here.
  const apiUrl = (name: string, fallback: string) => {
    const value = (env[name] || fallback).replace(/\/+$/, '');
    if (!API_URL.test(value))
      errors.push(
        `${name} must be an http:// or https:// URL without a user name, password, query or fragment`,
      );
    return value;
  };
  const cloudflareApiUrl = apiUrl(
    'ZILL_CLOUDFLARE_API_URL',
    CLOUDFLARE_API_URL,
  );
  const hetznerApiUrl = apiUrl('ZILL_HETZNER_API_URL', HETZNER_API_URL);
  const digitaloceanApiUrl = apiUrl(
    'ZILL_DIGITALOCEAN_API_URL',
    DIGITALOCEAN_API_URL,
  );

  const cluster = clusterConfig(env, errors);

  if (errors.length)
    throw new Error(`Invalid configuration: ${errors.join('; ')}`);
  return {
    port,
    host,
    databaseUrl,
    production,
    secureCookies: publicUrl.startsWith('https://'),
    secretKey,
    publicUrl,
    thisServerHost,
    activityRecheckMs,
    setupToken,
    mode,
    updateDir,
    repoUrl,
    updateCheck: updateCheck === 'on',
    cloudflareApiUrl,
    hetznerApiUrl,
    digitaloceanApiUrl,
    cluster,
  };
}

/** A Kubernetes object's name: lower-case letters, digits, hyphens and dots. */
const OBJECT_NAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
/** A namespace's, and a CloudNativePG Cluster's, whose Services are named after it. */
const LABEL_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The six ZILL_CLUSTER_* variables: all or none, though the Ingress class and
 * annotations may be empty. Only their shape is checked: whether the cluster
 * answers and has what they name is the run's to find out, so a cluster that
 * is down never stops the API.
 */
function clusterConfig(
  env: NodeJS.ProcessEnv,
  errors: string[],
): ClusterConfig | undefined {
  const read = (name: string) => env[`ZILL_CLUSTER_${name}`] || '';
  const cluster = {
    namespace: read('NAMESPACE'),
    postgres: read('POSTGRES'),
    storageClass: read('STORAGE_CLASS'),
    runtimeImage: read('RUNTIME_IMAGE'),
  };
  const ingressClass = read('INGRESS_CLASS');
  const annotations = read('INGRESS_ANNOTATIONS');
  if (![...Object.values(cluster), ingressClass, annotations].some(Boolean))
    return undefined;

  const name = (variable: string, value: string, rule: RegExp) => {
    if (!value)
      errors.push(
        `ZILL_CLUSTER_${variable} is required with the other ZILL_CLUSTER_ variables`,
      );
    else if (!rule.test(value))
      errors.push(
        `ZILL_CLUSTER_${variable} must be the name of a Kubernetes object`,
      );
  };
  name('NAMESPACE', cluster.namespace, LABEL_NAME);
  name('POSTGRES', cluster.postgres, LABEL_NAME);
  name('STORAGE_CLASS', cluster.storageClass, OBJECT_NAME);
  if (ingressClass) name('INGRESS_CLASS', ingressClass, OBJECT_NAME);
  if (!cluster.runtimeImage)
    errors.push(
      'ZILL_CLUSTER_RUNTIME_IMAGE is required with the other ZILL_CLUSTER_ variables',
    );
  else if (/\s/.test(cluster.runtimeImage))
    errors.push('ZILL_CLUSTER_RUNTIME_IMAGE must be the name of an image');

  let ingressAnnotations: Record<string, string> = {};
  try {
    const parsed: object = JSON.parse(annotations || '{}') ?? {};
    if (
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      !Object.values(parsed).every((value) => typeof value === 'string')
    )
      throw new Error();
    ingressAnnotations = parsed as Record<string, string>;
  } catch {
    errors.push(
      'ZILL_CLUSTER_INGRESS_ANNOTATIONS must be a JSON object of strings',
    );
  }
  return {
    ...cluster,
    ingressClass: ingressClass || undefined,
    ingressAnnotations,
    kubeconfig: env.KUBECONFIG || undefined,
  };
}
