import { load } from 'js-yaml';
import { SshTools } from '../ssh/ssh-tools.js';
import { cloudConfig } from './cloud-config.js';

describe('the cloud-config of a created server', () => {
  it("installs Zillsh's key for root and the host key Zillsh made, and nothing else", async () => {
    const ssh = new SshTools();
    const login = await ssh.generateKeyPair();
    const host = await ssh.generateKeyPair();
    const hostPublicKey = host.publicKey.split(' ').slice(0, 2).join(' ');

    const userData = cloudConfig({
      authorizedKey: login.publicKey,
      hostPrivateKey: host.privateKey,
      hostPublicKey,
    });

    expect(userData.startsWith('#cloud-config\n')).toBe(true);
    expect(load(userData)).toEqual({
      disable_root: false,
      ssh_pwauth: false,
      ssh_authorized_keys: [login.publicKey],
      ssh_keys: {
        // As ssh-keygen wrote it, with its final newline.
        ed25519_private: host.privateKey,
        ed25519_public: hostPublicKey,
      },
    });
    // One private key only: the login key's stays with Zillsh.
    expect(userData.split('PRIVATE KEY-----').length).toBe(3);
  });

  it('refuses keys that could break out of their lines', () => {
    const keys = {
      authorizedKey: 'ssh-ed25519 AAAA zill',
      hostPrivateKey:
        '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n',
      hostPublicKey: 'ssh-ed25519 AAAA',
    };
    expect(() => cloudConfig(keys)).not.toThrow();
    expect(() =>
      cloudConfig({ ...keys, authorizedKey: 'ssh-ed25519 AAAA\nruncmd: [x]' }),
    ).toThrow('Invalid host key');
    expect(() =>
      cloudConfig({
        ...keys,
        hostPrivateKey: `${keys.hostPrivateKey}runcmd: [x]\n`,
      }),
    ).toThrow('The host key is not an OpenSSH private key');
  });
});
