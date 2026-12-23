import { ObjectSerializer } from '@kubernetes/client-node/dist/serializer.js';
import type { KubernetesObject } from '@kubernetes/client-node';
import type { ClusterConfig } from '../../config/config.js';
import { confSecrets } from './cluster-instances.js';
import { nginxSite, odooConf } from './instance-files.js';
import { InstanceObjects } from './instance-objects.js';
import { ContainerLog } from './pods.js';

const conf = (own: string, production = false) =>
  odooConf('k3x9m2pa', { databaseHost: 'postgres-rw', production, own });

describe('odoo.conf in a cluster', () => {
  it('holds each key once: workers in Zillsh’s place, the other lines after', () => {
    const { text, managed, prefork } = conf(
      '; mine\nworkers = 2\nlimit_time_cpu = 60\n',
    );
    expect(prefork).toBe(true);
    expect(text.match(/^workers/gm)).toHaveLength(1);
    expect(text).toMatch(
      /^workers = 2$[\s\S]*^; From the instance's configuration in Zillsh\.\n; mine\nlimit_time_cpu = 60\n$/m,
    );
    expect(text).not.toMatch(/addons_path|db_password/);
    // The dashboard shows these lines, then the instance's own.
    expect(managed).not.toMatch(/^workers/m);
    expect(managed).toContain('admin_passwd = ********');
  });

  it('runs threaded with no text, or with workers that are no number', () => {
    expect(conf('').prefork).toBe(false);
    expect(conf('').text).toMatch(/^workers = 0$/m);
    expect(conf('').text).not.toContain('From the instance');
    expect(conf('workers = abc\n').prefork).toBe(false);
  });

  it('knows the values to keep out of a log', () => {
    expect(
      confSecrets(
        'smtp_password = a=b c\n; password = no value of ours\nworkers = 2000\napi_key = xyzw\n',
      ),
    ).toEqual(expect.arrayContaining(['a=b c', 'xyzw']));
    expect(confSecrets('workers = 2000\n')).toEqual([]);
  });
});

describe('the site', () => {
  const site = (prefork: boolean, stopped = false) =>
    nginxSite('k3x9m2pa', {
      hostname: 'shop.zill.test',
      odooHost: 'zill-k3x9m2pa-odoo.odoo.svc.cluster.local',
      prefork,
      stopped,
    });

  it('sends websockets to the second port only with prefork', () => {
    expect(site(false)).not.toContain(':8072');
    expect(site(true)).toMatch(/upstream websocket \{[^}]*:8072 resolve;/);
    expect(site(true)).toContain('proxy_pass http://websocket;');
  });

  it('answers the check, and nothing else of Odoo, while stopped', () => {
    expect(site(false, true)).not.toContain('proxy_pass');
    expect(site(false, true)).toContain('return 503');
    expect(site(false, true)).toContain('return 200 "k3x9m2pa"');
  });
});

describe('an instance’s objects', () => {
  const objects = new InstanceObjects(
    {
      namespace: 'odoo',
      postgres: 'postgres',
      storageClass: 'nfs',
      ingressAnnotations: {},
      runtimeImage: 'zillsh-odoo:1',
    } satisfies ClusterConfig,
    'k3x9m2pa',
    '1f0c2a9b-0000-4000-8000-000000000000',
  );
  const of = (production: boolean) => ({
    id: 'k3x9m2pa',
    production,
    release: { name: 'r1', arch: 'arm64' },
  });

  it('loses nothing on its way to Kubernetes', () => {
    const sent = (object: KubernetesObject) =>
      ObjectSerializer.serialize(
        object,
        object.apiVersion!.includes('cnpg')
          ? 'KubernetesObject'
          : `V1${object.kind}`,
      ) as object;
    const built = objects.build({ fetch: {}, build: {} }, { a: 'b' }, {}, 60);
    const filled = objects.databaseJob(of(false), {}, 'c', 60);
    const all = [
      objects.volume(10),
      objects.role(),
      objects.database(),
      ...objects.policies(),
      objects.noMail(),
      objects.mailGuard(),
      built.job,
      ...built.reads,
      filled.job,
      ...filled.reads,
      objects.odooConf(conf('')),
      objects.odooService(),
      objects.odoo(of(false), conf(''), 1),
      ...objects.site('shop.zill.test', true, false).objects,
    ];
    // The client leaves out what it doesn't know, without a word.
    for (const object of all)
      expect(JSON.parse(JSON.stringify(sent(object)))).toEqual(
        JSON.parse(JSON.stringify(object).replaceAll('"_from":', '"from":')),
      );
    const policies = JSON.stringify(objects.policies().map(sent));
    expect(policies).toContain('"from":[{"podSelector"');
  });

  it('shows the deploy keys to the fetch step alone, and to no pod’s spec', () => {
    const { job, reads } = objects.build(
      { fetch: {}, build: {} },
      { r4n8q2xd: 'THE-KEY' },
      {},
      60,
    );
    const spec = job.spec!.template.spec!;
    const mounting = [...spec.initContainers!, ...spec.containers].filter((c) =>
      c.volumeMounts!.some(({ name }) => name === 'keys'),
    );
    expect(mounting.map(({ name }) => name)).toEqual(['fetch']);
    expect(JSON.stringify(job)).not.toContain('THE-KEY');
    expect(
      reads.filter((read) => JSON.stringify(read).includes('THE-KEY')),
    ).toMatchObject([{ kind: 'Secret' }]);
  });

  it('gives a new admin password through a Secret alone', () => {
    const { job, reads } = objects.databaseJob(
      of(true),
      {},
      'THE-PASSWORD',
      60,
    );
    expect(JSON.stringify(job)).not.toContain('THE-PASSWORD');
    expect(
      reads.filter((read) => JSON.stringify(read).includes('THE-PASSWORD')),
    ).toMatchObject([{ kind: 'Secret' }]);
  });

  it('guards against mail off production only', () => {
    const odoo = (production: boolean) =>
      JSON.stringify(objects.odoo(of(production), conf('', production), 1));
    expect(odoo(false)).toContain('mail-guard');
    expect(odoo(true)).not.toContain('mail-guard');
    expect(
      JSON.stringify(objects.databaseJob(of(false), {}, null, 60).job),
    ).toContain('mail-guard');
  });
});

describe('a container’s log, read again and again', () => {
  const read = () => {
    const lines: string[] = [];
    return { lines, log: new ContainerLog((line) => lines.push(line)) };
  };

  it('gives each line once, in order, though reads overlap', () => {
    const { lines, log } = read();
    // The second line isn't whole yet.
    expect(
      log.add('2026-12-23T10:00:00.1Z a\n2026-12-23T10:00:00.12Z b', false),
    ).toBe(false);
    log.add(
      '2026-12-23T10:00:00.1Z a\n2026-12-23T10:00:00.12Z bb\n2026-12-23T10:00:00.12Z c\n',
      false,
    );
    log.add('2026-12-23T10:00:00.12Z c\n2026-12-23T10:00:01Z d', true);
    expect(lines).toEqual(['a', 'bb', 'c', 'd']);
  });

  it('keeps the result out of the log, and the last reason', () => {
    const { lines, log } = read();
    log.add(
      '2026-12-23T10:00:00Z ZILLSH-RESULT {"a":1}\n2026-12-23T10:00:01Z ZILLSH-RESULT {"a":2}\n2026-12-23T10:00:02Z Zillsh: no\n',
      true,
    );
    expect(lines).toEqual(['Zillsh: no']);
    expect(log.result).toBe('{"a":2}');
    expect(log.reason).toBe('no');
  });

  it('leaves the rest out past 5 MB', () => {
    const { lines, log } = read();
    const long = 'x'.repeat(1024 * 1024);
    for (let i = 0; i < 9; i++)
      log.add(`2026-12-23T10:00:0${i}Z ${long}\n`, false);
    expect(lines).toHaveLength(6);
    expect(lines.at(-1)).toMatch(/prints too much/);
  });
});
