import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { loadEngineConfig } from '../../engine/engine.config.js';
import {
  ansibleVersionOf,
  firstWord,
  readBuildInfo,
  redisVersionOf,
  serverToolsOf,
} from './about.service.js';

describe('the About facts', () => {
  it("reads each version from its tool's own words, and nothing else", () => {
    expect(firstWord('18.7 (Debian 18.7-1.pgdg13+1)')).toBe('18.7');
    expect(firstWord('18.7')).toBe('18.7');
    expect(
      redisVersionOf(
        '# Server\r\nredis_version:8.12.1\r\nredis_mode:standalone\r\n',
      ),
    ).toBe('8.12.1');
    expect(redisVersionOf('# Server\r\n')).toBeNull();
    const ansible = [
      'ansible-playbook [core 2.22.1]',
      '  config file = /workspace/infra/ansible/ansible.cfg',
      '  python version = 3.13.18 (main) [GCC 14.2.0] (/opt/ansible/bin/python3)',
    ].join('\n');
    expect(ansibleVersionOf(ansible)).toBe('2.22.1');
    expect(ansibleVersionOf('ansible-playbook 2.9.6')).toBeNull();
  });

  describe('readBuildInfo', () => {
    let dir: string;
    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'about-'));
      await writeFile(join(dir, 'package.json'), '{"version": "0.1.0"}');
    });
    afterEach(() => rm(dir, { recursive: true }));

    it("takes build-info.json's version, commit, date and packages, without the rest", async () => {
      await writeFile(
        join(dir, 'build-info.json'),
        JSON.stringify({
          version: '0.2.0',
          commit: 'a5c1cd1',
          builtAt: '2026-12-13T10:00:00.000Z',
          license: 'MIT License…',
          packages: [
            { name: 'pg', version: '8.23.1', license: 'MIT', paths: ['/x'] },
          ],
        }),
      );
      expect(await readBuildInfo(dir)).toEqual({
        version: '0.2.0',
        commit: 'a5c1cd1',
        builtAt: '2026-12-13T10:00:00.000Z',
        packages: [{ name: 'pg', version: '8.23.1', license: 'MIT' }],
      });
    });

    it("without it, the app's package.json version, and no commit, date or packages", async () => {
      expect(await readBuildInfo(dir)).toEqual({
        version: '0.1.0',
        commit: null,
        builtAt: null,
        packages: [],
      });
    });
  });

  describe('serverToolsOf', () => {
    it('reads infra/ansible/server-tools.yml: the eight tools, each with a license and an https link', async () => {
      const yaml = await readFile(
        join(loadEngineConfig().ansibleDir, 'server-tools.yml'),
        'utf8',
      );
      const tools = serverToolsOf(load(yaml));
      expect(tools.map((tool) => tool.name)).toEqual([
        'Odoo',
        'Nginx',
        'PostgreSQL',
        'rclone',
        'uv',
        'wkhtmltopdf',
        'Mailpit',
        'Certbot',
      ]);
      expect(tools.find((tool) => tool.name === 'Odoo')?.license).toBe(
        'LGPL-3.0',
      );
    });

    it('refuses a list that is not one, or a tool without its three fields', () => {
      expect(() => serverToolsOf(null)).toThrow('server_tools is not a list');
      expect(() => serverToolsOf({ server_tools: 'Odoo' })).toThrow(
        'server_tools is not a list',
      );
      expect(() =>
        serverToolsOf({
          server_tools: [
            { name: 'Odoo', license: 'LGPL-3.0', url: 'http://x' },
          ],
        }),
      ).toThrow('server_tools[0] needs a name, a license and an https:// url');
    });
  });
});
