import type { spawn as nodeSpawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import {
  BACKUP_FOLDER,
  Rclone,
  rcloneConfig,
  RcloneError,
  remotePath,
  SFTP_PATH,
  SFTP_USER,
  type SftpRemote,
  sftpProblem,
} from './rclone.js';

const HOST_KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHostKeyOfTheStorageBox';
const KEY =
  '-----BEGIN OPENSSH PRIVATE KEY-----\nTHE-PRIVATE-KEY\n-----END OPENSSH PRIVATE KEY-----';
const PASSWORD = 'the very secret password';
const withKey: SftpRemote = {
  host: 'u1.your-storagebox.de',
  port: 23,
  user: 'u1',
  hostKey: HOST_KEY,
  privateKey: KEY,
};
const withPassword: SftpRemote = {
  ...withKey,
  privateKey: undefined,
  password: PASSWORD,
};

interface Call {
  args: string[];
  input: string;
  /** rclone's folder and files as they were when it ran: name to [mode, text]. */
  files: Record<string, [number, string]>;
  dirMode: number;
}

/**
 * A stand-in for rclone: records each call, with the files its --config
 * names, and answers as `answer` says.
 */
function fakeRclone(
  answer: (args: string[]) => {
    code: number;
    stdout?: string;
    stderr?: string;
  },
) {
  const calls: Call[] = [];
  const spawn = ((_: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: () => true,
    });
    let input = '';
    const stdin = new Writable({
      write(chunk: Buffer, _encoding, done) {
        input += chunk.toString();
        done();
      },
    });
    Object.assign(child, { stdin });
    const conf = args[args.indexOf('--config') + 1];
    const call: Call = { args, input: '', files: {}, dirMode: 0 };
    if (args.includes('--config')) {
      const dir = dirname(conf);
      call.dirMode = statSync(dir).mode & 0o777;
      for (const name of ['rclone.conf', 'known_hosts', 'sftp_key'])
        if (existsSync(join(dir, name)))
          call.files[name] = [
            statSync(join(dir, name)).mode & 0o777,
            readFileSync(join(dir, name), 'utf8'),
          ];
    }
    calls.push(call);
    setImmediate(() => {
      call.input = input;
      const { code, stdout = '', stderr = '' } = answer(args);
      child.stdout.end(stdout);
      child.stderr.end(stderr);
      setImmediate(() => child.emit('close', code));
    });
    return child;
  }) as unknown as typeof nodeSpawn;
  return { calls, rclone: new Rclone(spawn) };
}

const ok = (args: string[]) =>
  args[0] === 'obscure' ? { code: 0, stdout: 'OBSCURED\n' } : { code: 0 };

describe('Rclone', () => {
  it('writes the config, the key and known_hosts as 0600 files in a 0700 folder, removed after, with no secret on a command line', async () => {
    const { calls, rclone } = fakeRclone(ok);
    await rclone.check(withKey, '/backups');

    expect(calls.map((c) => c.args[0])).toEqual(['mkdir', 'rmdir']);
    const [mkdir] = calls;
    expect(mkdir.args.join(' ')).not.toContain('PRIVATE-KEY');
    expect(mkdir.args.at(-1)).toMatch(
      /^zill:\/backups\/\.zillsh-check-[0-9a-f]{12}$/,
    );
    expect(mkdir.dirMode).toBe(0o700);
    expect(Object.values(mkdir.files).map(([mode]) => mode)).toEqual([
      0o600, 0o600, 0o600,
    ]);
    expect(mkdir.files['sftp_key'][1]).toBe(`${KEY}\n`);
    expect(mkdir.files['known_hosts'][1]).toBe(
      `[u1.your-storagebox.de]:23 ${HOST_KEY}\n`,
    );
    const dir = dirname(mkdir.args[mkdir.args.indexOf('--config') + 1]);
    expect(mkdir.files['rclone.conf'][1]).toBe(rcloneConfig(withKey, dir));
    expect(existsSync(dir)).toBe(false);
  });

  it('obscures a password through stdin, and writes only its obscured form', async () => {
    const { calls, rclone } = fakeRclone(ok);
    await rclone.purge(withPassword, 'backups', ['t/i/20261214T000000Z']);

    const [obscure, purge] = calls;
    expect(obscure.args).toEqual(['obscure', '-']);
    expect(obscure.input).toBe(PASSWORD);
    for (const call of calls)
      expect(call.args.join(' ')).not.toContain(PASSWORD);
    expect(purge.args[0]).toBe('purge');
    expect(purge.args.at(-1)).toBe('zill:backups/t/i/20261214T000000Z');
    expect(purge.files['sftp_key']).toBeUndefined();
    const conf = purge.files['rclone.conf'][1];
    expect(conf).toContain('pass = OBSCURED\n');
    expect(conf).not.toContain(PASSWORD);
    expect(conf).not.toContain('key_file');
  });

  it('takes a backup folder that is gone as deleted, and says why it refused one', async () => {
    const gone = fakeRclone((args) =>
      args[0] === 'purge'
        ? { code: 1, stderr: 'ERROR : directory not found\n' }
        : { code: 0 },
    );
    await gone.rclone.purge(withKey, '/backups', ['a', 'b']);
    expect(gone.calls).toHaveLength(2);

    const refused = fakeRclone(() => ({
      code: 1,
      stderr:
        "2026/12/14 10:00:00 ERROR : couldn't connect SFTP: ssh: handshake failed: ssh: unable to authenticate\n",
    }));
    await expect(
      refused.rclone.purge(withKey, '/backups', ['a']),
    ).rejects.toThrow(
      new RcloneError(
        'Could not delete a from SFTP storage u1@u1.your-storagebox.de:23: the login failed: it refused u1 with this key',
      ),
    );
  });

  it('streams a file, starting the answer before the first byte only', async () => {
    const { rclone } = fakeRclone((args) =>
      args[0] === 'cat' ? { code: 0, stdout: 'database bytes' } : { code: 0 },
    );
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (chunk: Buffer) => chunks.push(chunk));
    const start = vi.fn();
    await rclone.cat(withKey, '/backups', 'k/database.dump', out, start);
    expect(start).toHaveBeenCalledTimes(1);
    expect(Buffer.concat(chunks).toString()).toBe('database bytes');

    const missing = fakeRclone(() => ({
      code: 3,
      stderr: 'ERROR : k/database.dump: object not found\n',
    }));
    const never = vi.fn();
    await expect(
      missing.rclone.cat(withKey, '/backups', 'k/database.dump', out, never),
    ).rejects.toThrow(
      /Could not read k\/database.dump from .*object not found/,
    );
    expect(never).not.toHaveBeenCalled();
  });

  it('refuses a remote whose values could add a line to its files, or with both or neither secret', async () => {
    const { calls, rclone } = fakeRclone(ok);
    for (const remote of [
      { ...withKey, host: 'box\nkey_file = /etc/shadow' },
      { ...withKey, user: 'u1\npass = x' },
      { ...withKey, hostKey: `${HOST_KEY}\nevil` },
      { ...withKey, hostKey: 'ssh-dss AAAAB3NzaC1kc3M' },
      { ...withKey, password: PASSWORD },
      { ...withKey, privateKey: undefined },
    ])
      await expect(rclone.check(remote, '/backups')).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});

describe('rclone helpers', () => {
  it('writes the backup role settings for each host key type', () => {
    expect(rcloneConfig(withKey, '/tmp/x')).toBe(
      [
        '[zill]',
        'type = sftp',
        'host = u1.your-storagebox.de',
        'port = 23',
        'user = u1',
        'key_file = /tmp/x/sftp_key',
        'known_hosts_file = /tmp/x/known_hosts',
        'host_key_algorithms = ssh-ed25519',
        'shell_type = none',
        'md5sum_command = none',
        'sha1sum_command = none',
        '',
      ].join('\n'),
    );
    expect(
      rcloneConfig({ ...withKey, hostKey: 'ssh-rsa AAAAB3Nza' }, '/tmp/x'),
    ).toContain('host_key_algorithms = rsa-sha2-512 rsa-sha2-256 ssh-rsa\n');
  });

  it('names a host key that changed, a refused login and a path it may not use', () => {
    expect(
      sftpProblem(
        'ssh: handshake failed: knownhosts: key mismatch',
        withKey,
        '/b',
        'read',
      ),
    ).toBe(
      "its host key doesn't match the one recorded for it, so nothing was sent to it",
    );
    expect(
      sftpProblem('ssh: unable to authenticate', withPassword, '/b', 'read'),
    ).toBe('the login failed: it refused u1 with this password');
    expect(
      sftpProblem('mkdir: permission denied', withKey, '/b', 'write to'),
    ).toBe("u1 can't write to /b");
    expect(
      sftpProblem(
        '2026/12/14 10:00:00 ERROR : something else\n',
        withKey,
        '/b',
        'read',
      ),
    ).toBe('something else');
  });

  it('accepts the paths, folders and users the playbooks take, and nothing else', () => {
    expect(remotePath('/backups/', 'a', 'b')).toBe('zill:/backups/a/b');
    for (const ok of ['/', 'backups', '/home/u1/backups', 'a.b/c_d-e'])
      expect(SFTP_PATH.test(ok)).toBe(true);
    for (const bad of ['', '/backups/', '../x', 'a/./b', 'a//b', 'a b', 'a\nb'])
      expect(SFTP_PATH.test(bad)).toBe(false);
    expect(BACKUP_FOLDER.test('/srv/zillsh-backups')).toBe(true);
    for (const bad of ['/', 'srv/b', '/srv/..', '/srv/b/'])
      expect(BACKUP_FOLDER.test(bad)).toBe(false);
    for (const ok of ['u1', 'backup.user', 'u-1@box'])
      expect(SFTP_USER.test(ok)).toBe(true);
    for (const bad of ['-u', 'a b', 'a\nb', 'x'.repeat(65)])
      expect(SFTP_USER.test(bad)).toBe(false);
  });
});
