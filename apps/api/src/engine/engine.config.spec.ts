import { loadEngineConfig } from './engine.config.js';

describe('loadEngineConfig', () => {
  const valid = {
    REDIS_URL: 'redis://redis:6379',
    ZILL_ANSIBLE_DIR: '/ansible',
  };

  it('reads a valid environment, with a 60 minute default timeout', () => {
    expect(loadEngineConfig(valid)).toEqual({
      redis: {
        host: 'redis',
        port: 6379,
        username: undefined,
        password: undefined,
        db: 0,
      },
      ansibleDir: '/ansible',
      playbookTimeoutMs: 3_600_000,
    });
  });

  it('reads credentials, database and timeout', () => {
    const config = loadEngineConfig({
      ...valid,
      REDIS_URL: 'redis://user:p%40ss@cache:6380/2',
      ZILL_PLAYBOOK_TIMEOUT: '60',
    });
    expect(config.redis).toEqual({
      host: 'cache',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 2,
    });
    expect(config.playbookTimeoutMs).toBe(60_000);
  });

  it('has no mirrors unless set, and takes an empty value as unset', () => {
    const config = loadEngineConfig(valid);
    expect(config.odooSourceUrl).toBeUndefined();
    expect(config.releaseMirror).toBeUndefined();
    expect(
      loadEngineConfig({
        ...valid,
        ZILL_ODOO_SOURCE_URL: '',
        ZILL_RELEASE_MIRROR: '',
      }),
    ).toEqual(config);
  });

  it('reads the two mirrors, dropping the release mirror’s final slashes', () => {
    for (const [source, mirror, expected] of [
      ['git://mirror/odoo.git', 'http://mirror/github', 'http://mirror/github'],
      [
        'https://git.example.com:8443/mirrors/odoo.git',
        'https://files.example.com/github//',
        'https://files.example.com/github',
      ],
      [
        'http://10.0.0.5/odoo',
        'https://files.example.com',
        'https://files.example.com',
      ],
    ]) {
      expect(
        loadEngineConfig({
          ...valid,
          ZILL_ODOO_SOURCE_URL: source,
          ZILL_RELEASE_MIRROR: mirror,
        }),
      ).toMatchObject({ odooSourceUrl: source, releaseMirror: expected });
    }
  });

  it('refuses a mirror that is no plain URL, without echoing it', () => {
    for (const source of [
      'https://user:s3cret@git.example.com/odoo.git',
      'https://token@git.example.com/odoo.git',
      'ssh://git@example.com/odoo.git',
      'git@github.com:odoo/odoo.git',
      'file:///srv/odoo.git',
      'ext::sh -c id',
      '--upload-pack=id',
      'https://git.example.com/odoo.git?ref=17.0',
      'https://git.example.com/odoo.git#17.0',
      'https://git.example.com/odoo .git',
      'https://',
    ])
      expect(() =>
        loadEngineConfig({ ...valid, ZILL_ODOO_SOURCE_URL: source }),
      ).toThrow(
        /^Invalid configuration: ZILL_ODOO_SOURCE_URL must be an https:\/\/, http:\/\/ or git:\/\/ URL without a user name, password, query or fragment$/,
      );
    for (const mirror of [
      'https://user:s3cret@files.example.com',
      'git://mirror/github',
      'ftp://files.example.com',
      'https://files.example.com/github?x=1',
      'https://files.example.com/github#x',
      'mirror/github',
      '/',
    ])
      expect(() =>
        loadEngineConfig({ ...valid, ZILL_RELEASE_MIRROR: mirror }),
      ).toThrow(
        /^Invalid configuration: ZILL_RELEASE_MIRROR must be an https:\/\/ or http:\/\/ URL without a user name, password, query or fragment$/,
      );
  });

  it('names every missing or invalid variable without echoing values', () => {
    expect(() => loadEngineConfig({})).toThrow(
      'REDIS_URL is required; ZILL_ANSIBLE_DIR must be an absolute path',
    );
    const bad = {
      REDIS_URL: 'http://user:secret@x',
      ZILL_ANSIBLE_DIR: '/a',
      ZILL_PLAYBOOK_TIMEOUT: '-1',
    };
    expect(() => loadEngineConfig(bad)).toThrow(
      /REDIS_URL must be a redis:\/\/ URL; ZILL_PLAYBOOK_TIMEOUT/,
    );
    expect(() => loadEngineConfig(bad)).not.toThrow(/secret/);
  });
});
