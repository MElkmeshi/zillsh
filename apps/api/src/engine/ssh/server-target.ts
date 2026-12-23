import type { SecretBox } from '../../modules/secrets/secret-box.js';
import type { Server } from '../../modules/servers/entities.js';
import type { Target } from '../ansible/ansible-runner.js';

/**
 * How to reach a server: its trusted host key, and its key decrypted in
 * memory only. Everything that opens an SSH connection or runs a playbook
 * goes through here, so a cluster is refused here too (decision 0017).
 */
export function serverTarget(server: Server, secrets: SecretBox): Target {
  const { host, port, sshUser, privateKey, hostKey } = server;
  if (server.kind === 'cluster' || !host || !sshUser || !privateKey)
    throw new Error(`${server.name} is not reached over SSH`);
  if (!hostKey) throw new Error("the server's host key is not trusted yet");
  return {
    host,
    port,
    user: sshUser,
    privateKey: secrets.decrypt(privateKey),
    hostKey,
  };
}
