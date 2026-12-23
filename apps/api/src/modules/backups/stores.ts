// Reaching a backup storage of any kind (decision 0011), from the control
// plane and for the playbooks: S3 with the AWS SDK (storage.ts), SFTP and
// server folders with rclone (engine/rclone). Secrets are decrypted here, in
// memory only, and go to the SDK, to rclone's private files or to vars.json.
import { Injectable } from '@nestjs/common';
import type { Writable } from 'node:stream';
import { DataSource, type EntityManager } from 'typeorm';
import { Rclone, type SftpRemote } from '../../engine/rclone/rclone.js';
import type { Instance } from '../instances/entities.js';
import { SecretBox } from '../secrets/secret-box.js';
import { Server } from '../servers/entities.js';
import { BackupStorage, FOLDER_USER } from './entities.js';
import {
  type BackupFile,
  backupKey,
  checkAccess,
  deleteBackups,
  downloadLinks,
  type StorageAccess,
} from './storage.js';

/** Where a playbook reaches a folder on its own server. */
export const LOOPBACK = '127.0.0.1';

/** A storage that can't be used yet, or any more. The message says why, for people. */
export class StorageUnusable extends Error {}

/** Why backups can't go to the storage now, or null when they can. */
export function notReady(storage: BackupStorage): string | null {
  const name = `Backup storage ${storage.name}`;
  switch (storage.status) {
    case 'ready':
      return null;
    case 'untested':
      return `${name} has no recorded host key yet: test its connection first`;
    case 'setting_up':
      return `${name} is still being set up on its server`;
    case 'failed':
      return `${name} could not be set up on its server: edit it to try again, or remove it`;
    case 'removing':
      return `${name} is being removed`;
  }
}

/**
 * Where an instance backs up: the storage it picked, else its team's
 * default. Null when the team has none. Call it in the transaction that
 * stores what goes there: the share lock makes a removal of the storage wait
 * for it, and it wait for the removal.
 */
export async function storageOf(
  manager: EntityManager,
  instance: Pick<Instance, 'teamId' | 'backupStorageId'>,
): Promise<BackupStorage | null> {
  return manager.findOne(BackupStorage, {
    where: instance.backupStorageId
      ? { id: instance.backupStorageId, teamId: instance.teamId }
      : { teamId: instance.teamId, isDefault: true },
    lock: { mode: 'pessimistic_read' },
  });
}

/** A new backup's key in the storage: S3 keys start with its prefix; SFTP's path holds them. */
export const newBackupKey = (
  storage: BackupStorage,
  teamId: string,
  instanceId: string,
) => backupKey(storage.kind === 's3' ? storage.prefix : '', teamId, instanceId);

@Injectable()
export class BackupStores {
  constructor(
    private readonly dataSource: DataSource,
    private readonly secrets: SecretBox,
    private readonly rclone: Rclone,
  ) {}

  /**
   * The variables instance_backup, instance_restore, backup_export and a
   * deploy's restore take for the storage (playbook-contract.md):
   * `zill_storage_kind` and its set of variables.
   * Throws StorageUnusable when it can't be used.
   * `runsOn` is the server the playbook runs on: a folder on that same server
   * is reached on 127.0.0.1, as the address Zillsh uses for it may resolve only
   * where Zillsh runs (host.docker.internal for "This server" in Docker mode).
   */
  async playbookVars(
    storage: BackupStorage,
    runsOn: Server,
  ): Promise<Record<string, unknown>> {
    if (storage.kind === 's3') {
      const s3 = this.s3(storage);
      return {
        zill_storage_kind: 's3',
        zill_s3_endpoint: s3.endpoint,
        zill_s3_region: s3.region,
        zill_s3_bucket: s3.bucket,
        zill_s3_access_key: s3.accessKey,
        zill_s3_secret_key: s3.secretKey,
      };
    }
    const { remote, path } = await this.sftp(storage, storage.hostKey, runsOn);
    return {
      zill_storage_kind: 'sftp',
      zill_sftp_host: remote.host,
      zill_sftp_port: remote.port,
      zill_sftp_user: remote.user,
      zill_sftp_path: path,
      zill_sftp_host_key: remote.hostKey,
      ...(remote.password
        ? { zill_sftp_password: remote.password }
        : { zill_sftp_key: remote.privateKey }),
    };
  }

  /**
   * Checks the storage takes a write: a small object on S3, a folder over
   * SFTP. `hostKey` replaces an SFTP storage's recorded one, for its first
   * test. Throws with the storage's message.
   */
  async check(storage: BackupStorage, hostKey?: string): Promise<void> {
    if (storage.kind === 's3')
      return checkAccess(this.s3(storage), storage.prefix);
    const { remote, path } = await this.sftp(storage, hostKey);
    await this.rclone.check(remote, path);
  }

  /** Deletes backups' files from the storage. Throws when it refuses any. */
  async deleteBackups(storage: BackupStorage, keys: string[]): Promise<void> {
    if (!keys.length) return;
    if (storage.kind === 's3') return deleteBackups(this.s3(storage), keys);
    const { remote, path } = await this.sftp(storage);
    await this.rclone.purge(remote, path, keys);
  }

  /** S3: links to these files of a backup, valid 15 minutes. */
  links(storage: BackupStorage, key: string, files: readonly BackupFile[]) {
    return downloadLinks(this.s3(storage), key, files);
  }

  /** SFTP: streams one of a backup's files to `out`, calling `start` before its first byte (Rclone.cat). */
  async stream(
    storage: BackupStorage,
    key: string,
    file: string,
    out: Writable,
    start: () => void,
  ): Promise<void> {
    const { remote, path } = await this.sftp(storage);
    await this.rclone.cat(remote, path, `${key}/${file}`, out, start);
  }

  private s3(storage: BackupStorage): StorageAccess {
    const { endpoint, region, bucket, accessKey, secretKey } = storage;
    if (!endpoint || !region || !bucket || !accessKey || !secretKey)
      throw new StorageUnusable(`Backup storage ${storage.name} is incomplete`);
    return {
      endpoint,
      region,
      bucket,
      accessKey,
      secretKey: this.secrets.decrypt(secretKey),
    };
  }

  /**
   * How rclone reaches an SFTP storage or a server folder. A server folder
   * logs in as zillsh-backup on its server's address and SSH port, checked
   * against the host key Zillsh recorded for the server; on 127.0.0.1 from a
   * playbook on that same server (`runsOn`).
   */
  private async sftp(
    storage: BackupStorage,
    hostKey = storage.hostKey,
    runsOn?: Server,
  ): Promise<{ remote: SftpRemote; path: string }> {
    const privateKey = storage.privateKey
      ? this.secrets.decrypt(storage.privateKey)
      : undefined;
    if (storage.kind === 'sftp') {
      if (!storage.host || !storage.port || !storage.user || !storage.path)
        throw new StorageUnusable(
          `Backup storage ${storage.name} is incomplete`,
        );
      if (!hostKey)
        throw new StorageUnusable(
          `Backup storage ${storage.name} has no recorded host key yet: test its connection first`,
        );
      const password = storage.password
        ? this.secrets.decrypt(storage.password)
        : undefined;
      return {
        remote: {
          host: storage.host,
          port: storage.port,
          user: storage.user,
          hostKey,
          ...(password ? { password } : { privateKey }),
        },
        path: storage.path,
      };
    }
    const server =
      storage.serverId &&
      (await this.dataSource.manager.findOneBy(Server, {
        id: storage.serverId,
      }));
    if (!server)
      throw new StorageUnusable(`Backup storage ${storage.name} has no server`);
    if (!storage.path)
      throw new StorageUnusable(
        `Backup storage ${storage.name} is not set up on server ${server.name} yet`,
      );
    if (!server.hostKey)
      throw new StorageUnusable(
        `Server ${server.name}, which holds backup storage ${storage.name}, has no trusted host key: check its connection and bootstrap it`,
      );
    return {
      remote: {
        // ponytail: the same SSH port as from Zillsh; a server reached through a
        // forwarded port would need its own port here.
        host: server.id === runsOn?.id ? LOOPBACK : (server.host as string),
        port: server.port,
        user: FOLDER_USER,
        hostKey: server.hostKey,
        privateKey,
      },
      path: storage.path,
    };
  }
}
