// The user data of a machine Zillsh creates at a provider (decision 0012, M23
// point 4): a #cloud-config that installs Zillsh's login key for root, and the
// ed25519 host key Zillsh made, so the host key is trusted from the start and
// never on first sight. It holds a private key: it is built in the job that
// sends it, and never stored, logged or put in a job payload.
import { assertHostKey } from '../ssh/rules.js';

export interface CloudConfigKeys {
  /** Zillsh's public key for the server: root's authorized key. */
  authorizedKey: string;
  /** The machine's ed25519 host key: its OpenSSH private key… */
  hostPrivateKey: string;
  /** …and its public line, "ssh-ed25519 AAAA…". */
  hostPublicKey: string;
}

const PRIVATE_KEY =
  /^-----BEGIN OPENSSH PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+\n-----END OPENSSH PRIVATE KEY-----$/;

/**
 * Real cloud-init reads it as Hetzner's and DigitalOcean's Ubuntu 24.04 do:
 * `ssh_pwauth: false` turns password logins off, since both providers set a
 * root password when no SSH key of theirs is given;
 * `ssh_authorized_keys` go to the default user and to root, and
 * `disable_root: false` keeps root's without the "log in as …" prefix;
 * `ssh_keys` replace the host keys before sshd starts. Written by hand, each
 * single-line value a JSON string (a YAML double-quoted scalar), the private
 * key a literal block.
 */
export function cloudConfig(keys: CloudConfigKeys): string {
  assertHostKey(keys.authorizedKey);
  assertHostKey(keys.hostPublicKey);
  const privateKey = keys.hostPrivateKey.trim();
  if (!PRIVATE_KEY.test(privateKey))
    throw new Error('The host key is not an OpenSSH private key');
  return [
    '#cloud-config',
    'disable_root: false',
    'ssh_pwauth: false',
    'ssh_authorized_keys:',
    `  - ${JSON.stringify(keys.authorizedKey)}`,
    'ssh_keys:',
    '  ed25519_private: |',
    ...privateKey.split('\n').map((line) => `    ${line}`),
    `  ed25519_public: ${JSON.stringify(keys.hostPublicKey)}`,
    '',
  ].join('\n');
}
