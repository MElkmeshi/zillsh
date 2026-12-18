import type { DataSource } from 'typeorm';
import type { Rclone } from '../../engine/rclone/rclone.js';
import type { SecretBox } from '../secrets/secret-box.js';
import type { Server } from '../servers/entities.js';
import type { BackupStorage } from './entities.js';
import { BackupStores } from './stores.js';

// The folder's server as Zillsh reaches it: "This server" in Docker mode.
const folderServer = {
  id: 'folder-server',
  name: 'localhost',
  host: 'host.docker.internal',
  port: 22,
  hostKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFolderServerHostKey',
} as Server;

const storage = {
  name: 'backups',
  kind: 'server_folder',
  serverId: folderServer.id,
  path: '/backups',
  privateKey: 'sealed',
} as BackupStorage;

const stores = new BackupStores(
  {
    manager: { findOneBy: () => Promise.resolve(folderServer) },
  } as unknown as DataSource,
  { decrypt: () => 'private key' } as unknown as SecretBox,
  {} as Rclone,
);

describe("a server folder's playbook variables", () => {
  it('reach the folder on 127.0.0.1 when the backup runs on its own server', async () => {
    const vars = await stores.playbookVars(storage, folderServer);
    expect(vars).toMatchObject({
      zill_storage_kind: 'sftp',
      zill_sftp_host: '127.0.0.1',
      zill_sftp_port: 22,
      zill_sftp_user: 'zillsh-backup',
      zill_sftp_host_key: folderServer.hostKey,
    });
  });

  it("reach it at the server's address from another server", async () => {
    const other = { id: 'other-server' } as Server;
    const vars = await stores.playbookVars(storage, other);
    expect(vars).toMatchObject({ zill_sftp_host: 'host.docker.internal' });
  });
});
