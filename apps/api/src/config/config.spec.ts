import { loadConfig } from './config.js';

describe('loadConfig', () => {
  const url = 'postgres://zill:secret@db:5432/zill';
  const key = Buffer.alloc(32, 7).toString('base64');
  const base = {
    DATABASE_URL: url,
    ZILL_SECRET_KEY: key,
    ZILL_PUBLIC_URL: 'https://zill.example.test/',
  };

  it('reads a valid environment', () => {
    expect(loadConfig({ ...base, PORT: '4000' })).toEqual({
      port: 4000,
      databaseUrl: url,
      production: false,
      secureCookies: true,
      secretKey: Buffer.alloc(32, 7),
      publicUrl: 'https://zill.example.test',
      thisServerHost: 'host.docker.internal',
      activityRecheckMs: 60_000,
      mode: 'development',
      updateCheck: true,
      cloudflareApiUrl: 'https://api.cloudflare.com/client/v4',
      hetznerApiUrl: 'https://api.hetzner.cloud/v1',
      digitaloceanApiUrl: 'https://api.digitalocean.com/v2',
    });
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).production).toBe(
      true,
    );
  });

  it('reads the ZILL_CLUSTER_ variables, all or none, and never echoes one', () => {
    expect(loadConfig(base).cluster).toBeUndefined();
    // KUBECONFIG alone, as on a developer's machine, is no cluster to use.
    expect(
      loadConfig({ ...base, KUBECONFIG: '/kubeconfig/config' }).cluster,
    ).toBeUndefined();
    const four = {
      ...base,
      ZILL_CLUSTER_NAMESPACE: 'zillsh-instances',
      ZILL_CLUSTER_POSTGRES: 'postgres',
      ZILL_CLUSTER_STORAGE_CLASS: 'nfs.example',
      ZILL_CLUSTER_RUNTIME_IMAGE: 'docker.io/herawais/zillsh-odoo:0.17.0',
    };
    const cluster = {
      namespace: 'zillsh-instances',
      postgres: 'postgres',
      storageClass: 'nfs.example',
      runtimeImage: 'docker.io/herawais/zillsh-odoo:0.17.0',
      ingressAnnotations: {},
    };
    expect(loadConfig(four).cluster).toEqual(cluster);
    // As the chart gives them with no class and no annotations.
    for (const none of ['{}', 'null', ''])
      expect(
        loadConfig({
          ...four,
          ZILL_CLUSTER_INGRESS_CLASS: '',
          ZILL_CLUSTER_INGRESS_ANNOTATIONS: none,
        }).cluster,
      ).toEqual(cluster);
    expect(
      loadConfig({
        ...four,
        ZILL_CLUSTER_INGRESS_CLASS: 'traefik',
        ZILL_CLUSTER_INGRESS_ANNOTATIONS: '{"a.example/b":"c"}',
        // It need not exist: the cluster may be down when the API starts.
        KUBECONFIG: '/nowhere/config',
      }).cluster,
    ).toEqual({
      ...cluster,
      ingressClass: 'traefik',
      ingressAnnotations: { 'a.example/b': 'c' },
      kubeconfig: '/nowhere/config',
    });

    for (const name of [
      'NAMESPACE',
      'POSTGRES',
      'STORAGE_CLASS',
      'RUNTIME_IMAGE',
    ])
      expect(() =>
        loadConfig({ ...four, [`ZILL_CLUSTER_${name}`]: '' }),
      ).toThrow(
        `ZILL_CLUSTER_${name} is required with the other ZILL_CLUSTER_ variables`,
      );
    expect(() =>
      loadConfig({ ...base, ZILL_CLUSTER_INGRESS_CLASS: 'traefik' }),
    ).toThrow('ZILL_CLUSTER_NAMESPACE is required');
    for (const [name, bad, message] of [
      ['NAMESPACE', 'Not_One', 'must be the name of a Kubernetes object'],
      ['INGRESS_CLASS', 'a b', 'must be the name of a Kubernetes object'],
      ['RUNTIME_IMAGE', 'two words', 'must be the name of an image'],
      ['INGRESS_ANNOTATIONS', '{oops', 'must be a JSON object of strings'],
      ['INGRESS_ANNOTATIONS', '["x-1"]', 'must be a JSON object of strings'],
      ['INGRESS_ANNOTATIONS', '{"x-1":1}', 'must be a JSON object of strings'],
      ['INGRESS_ANNOTATIONS', '"x-1"', 'must be a JSON object of strings'],
    ]) {
      const load = () => loadConfig({ ...four, [`ZILL_CLUSTER_${name}`]: bad });
      expect(load).toThrow(`ZILL_CLUSTER_${name} ${message}`);
      expect(load).not.toThrow(bad);
    }
  });

  it("reads ZILL_CLOUDFLARE_API_URL, Cloudflare's own when unset, and never echoes it", () => {
    const fake = 'http://fakeapis/cloudflare/client/v4';
    expect(
      loadConfig({ ...base, ZILL_CLOUDFLARE_API_URL: `${fake}/` })
        .cloudflareApiUrl,
    ).toBe(fake);
    expect(
      loadConfig({ ...base, ZILL_CLOUDFLARE_API_URL: '' }).cloudflareApiUrl,
    ).toBe('https://api.cloudflare.com/client/v4');
    for (const bad of [
      'ftp://fakeapis/v4',
      'http://user:pass@fakeapis/v4',
      'http://fakeapis/v4?x=1',
    ]) {
      const load = () => loadConfig({ ...base, ZILL_CLOUDFLARE_API_URL: bad });
      expect(load).toThrow(
        'ZILL_CLOUDFLARE_API_URL must be an http:// or https:// URL without a user name, password, query or fragment',
      );
      expect(load).not.toThrow(bad);
    }
  });

  it("reads Hetzner's and DigitalOcean's API URLs, their own when unset, never echoed", () => {
    const env = {
      ...base,
      ZILL_HETZNER_API_URL: 'http://fakeapis/hetzner/v1/',
      ZILL_DIGITALOCEAN_API_URL: 'http://fakeapis/digitalocean/v2',
    };
    expect(loadConfig(env)).toMatchObject({
      hetznerApiUrl: 'http://fakeapis/hetzner/v1',
      digitaloceanApiUrl: 'http://fakeapis/digitalocean/v2',
    });
    expect(
      loadConfig({ ...base, ZILL_HETZNER_API_URL: '' }).hetznerApiUrl,
    ).toBe('https://api.hetzner.cloud/v1');
    for (const name of ['ZILL_HETZNER_API_URL', 'ZILL_DIGITALOCEAN_API_URL']) {
      const bad = 'http://user:pass@fakeapis/v1';
      const load = () => loadConfig({ ...base, [name]: bad });
      expect(load).toThrow(
        `${name} must be an http:// or https:// URL without a user name, password, query or fragment`,
      );
      expect(load).not.toThrow(bad);
    }
  });

  it('gives cookies the Secure flag only when ZILL_PUBLIC_URL is https', () => {
    const http = { ...base, ZILL_PUBLIC_URL: 'http://203.0.113.7:3000' };
    expect(loadConfig({ ...http, NODE_ENV: 'production' }).secureCookies).toBe(
      false,
    );
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).secureCookies).toBe(
      true,
    );
  });

  it('reads ZILL_SETUP_TOKEN, and refuses it in production without echoing it', () => {
    const token = 'zill-dev-setup-token';
    expect(loadConfig(base).setupToken).toBeUndefined();
    expect(loadConfig({ ...base, ZILL_SETUP_TOKEN: '' }).setupToken).toBe(
      undefined,
    );
    expect(loadConfig({ ...base, ZILL_SETUP_TOKEN: token }).setupToken).toBe(
      token,
    );
    const production = {
      ...base,
      ZILL_SETUP_TOKEN: token,
      NODE_ENV: 'production',
    };
    expect(() => loadConfig(production)).toThrow(
      'ZILL_SETUP_TOKEN must not be set when NODE_ENV is production',
    );
    expect(() => loadConfig(production)).not.toThrow(token);
  });

  it('reads ZILL_MODE, development when unset, and refuses any other value', () => {
    expect(loadConfig({ ...base, ZILL_MODE: 'docker' }).mode).toBe('docker');
    expect(loadConfig({ ...base, ZILL_MODE: 'native' }).mode).toBe('native');
    expect(loadConfig({ ...base, ZILL_MODE: 'kubernetes' }).mode).toBe(
      'kubernetes',
    );
    expect(loadConfig({ ...base, ZILL_MODE: '' }).mode).toBe('development');
    expect(() => loadConfig({ ...base, ZILL_MODE: 'k8s' })).toThrow(
      'ZILL_MODE must be docker, native or kubernetes',
    );
  });

  it('reads the updater: ZILL_UPDATE_DIR, ZILL_REPO_URL and ZILL_UPDATE_CHECK, and never echoes the URL', () => {
    expect(loadConfig(base)).toMatchObject({
      updateDir: undefined,
      repoUrl: undefined,
      updateCheck: true,
    });
    const url = 'https://zillsh:token@git.example.test/zillsh.git';
    const updater = {
      ...base,
      ZILL_UPDATE_DIR: '/var/lib/zillsh/update',
      ZILL_REPO_URL: url,
    };
    expect(loadConfig(updater)).toMatchObject({
      updateDir: '/var/lib/zillsh/update',
      repoUrl: url,
      updateCheck: true,
    });
    // Empty is unset, as compose.prod.yml passes it without the installer.
    expect(loadConfig({ ...base, ZILL_UPDATE_DIR: '' }).updateDir).toBe(
      undefined,
    );
    // A local path is no error: the check just doesn't run.
    expect(
      loadConfig({ ...base, ZILL_REPO_URL: '/srv/zillsh.git' }).repoUrl,
    ).toBe('/srv/zillsh.git');
    expect(loadConfig({ ...base, ZILL_UPDATE_CHECK: 'off' }).updateCheck).toBe(
      false,
    );
    expect(loadConfig({ ...base, ZILL_UPDATE_CHECK: 'on' }).updateCheck).toBe(
      true,
    );
    expect(() => loadConfig({ ...base, ZILL_UPDATE_CHECK: 'false' })).toThrow(
      'ZILL_UPDATE_CHECK must be on or off',
    );
    const relative = { ...updater, ZILL_UPDATE_DIR: 'update' };
    expect(() => loadConfig(relative)).toThrow(
      'ZILL_UPDATE_DIR must be an absolute path',
    );
    expect(() => loadConfig(relative)).not.toThrow(/token/);
  });

  it('reads ACTIVITY_RECHECK_MS', () => {
    expect(
      loadConfig({ ...base, ACTIVITY_RECHECK_MS: '1000' }).activityRecheckMs,
    ).toBe(1000);
    expect(() => loadConfig({ ...base, ACTIVITY_RECHECK_MS: 'soon' })).toThrow(
      'ACTIVITY_RECHECK_MS must be',
    );
  });

  it('defaults the port to 3000', () => {
    expect(loadConfig(base).port).toBe(3000);
  });

  it('reads HOST, an IP address; unset or empty, every interface as before', () => {
    expect(loadConfig(base).host).toBeUndefined();
    expect(loadConfig({ ...base, HOST: '' }).host).toBeUndefined();
    expect(loadConfig({ ...base, HOST: '127.0.0.1' }).host).toBe('127.0.0.1');
    expect(loadConfig({ ...base, HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
    expect(loadConfig({ ...base, HOST: '::1' }).host).toBe('::1');
    for (const bad of ['localhost', '127.0.0', '127.0.0.1:3000', ' 127.0.0.1'])
      expect(() => loadConfig({ ...base, HOST: bad })).toThrow(
        'Invalid configuration: HOST must be an IP address, such as 127.0.0.1',
      );
  });

  it("reads ZILL_THIS_SERVER_HOST, host.docker.internal when unset, and refuses what isn't a host", () => {
    expect(loadConfig(base).thisServerHost).toBe('host.docker.internal');
    for (const host of ['127.0.0.1', '::1', 'zill-host.example.test'])
      expect(
        loadConfig({ ...base, ZILL_THIS_SERVER_HOST: host }).thisServerHost,
      ).toBe(host);
    const refused =
      'Invalid configuration: ZILL_THIS_SERVER_HOST must be a host name or IP address';
    for (const bad of [
      '',
      ' ',
      '-oProxyCommand=x',
      'host name',
      '{{ lookup("pipe", "id") }}',
      'root@127.0.0.1',
      `${'a'.repeat(250)}.test`,
    ])
      expect(() => loadConfig({ ...base, ZILL_THIS_SERVER_HOST: bad })).toThrow(
        refused,
      );
  });

  it('names a missing DATABASE_URL', () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: undefined })).toThrow(
      'DATABASE_URL is required',
    );
    expect(() => loadConfig({ ...base, DATABASE_URL: '' })).toThrow(
      'DATABASE_URL is required',
    );
  });

  it('rejects a non-postgres URL without echoing it', () => {
    const bad = 'mysql://zill:secret@db/zill';
    expect(() => loadConfig({ ...base, DATABASE_URL: bad })).toThrow(
      'DATABASE_URL must be a postgres:// URL',
    );
    expect(() => loadConfig({ ...base, DATABASE_URL: bad })).not.toThrow(
      /secret/,
    );
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ ...base, PORT: '70000' })).toThrow(
      'PORT must be',
    );
  });

  it('needs a 32-byte ZILL_SECRET_KEY and never echoes it', () => {
    expect(() =>
      loadConfig({ DATABASE_URL: url, ZILL_PUBLIC_URL: 'http://x' }),
    ).toThrow('ZILL_SECRET_KEY is required');
    const short = Buffer.from('too short').toString('base64');
    expect(() => loadConfig({ ...base, ZILL_SECRET_KEY: short })).toThrow(
      'ZILL_SECRET_KEY must be 32 bytes, base64-encoded',
    );
    expect(() => loadConfig({ ...base, ZILL_SECRET_KEY: short })).not.toThrow(
      short,
    );
  });

  it('needs ZILL_PUBLIC_URL as an http(s) URL', () => {
    expect(() => loadConfig({ ...base, ZILL_PUBLIC_URL: '' })).toThrow(
      'ZILL_PUBLIC_URL is required',
    );
    expect(() =>
      loadConfig({ ...base, ZILL_PUBLIC_URL: 'zill.example.test' }),
    ).toThrow('ZILL_PUBLIC_URL must be an http:// or https:// URL');
  });
});
