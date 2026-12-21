// Talking to an S3-compatible storage from the control plane: checking
// access, signing download links, and (T-031) deleting expired backups. The
// backups themselves go straight from the server to the storage (T-028).
// SFTP storages and server folders go through rclone instead (stores.ts).
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomBytes } from 'node:crypto';

export interface StorageAccess {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
}

/**
 * A backup's files under its key: the database, the filestore (not in a
 * database-only backup), and Odoo's own zip once backup_export built it.
 */
export const BACKUP_FILES = [
  'database.dump',
  'filestore.tar.gz',
  'odoo.zip',
] as const;
export type BackupFile = (typeof BACKUP_FILES)[number];
const LINK_SECONDS = 15 * 60;

const client = (s: StorageAccess) =>
  new S3Client({
    endpoint: s.endpoint,
    region: s.region,
    forcePathStyle: true, // works with every S3-compatible server
    credentials: { accessKeyId: s.accessKey, secretAccessKey: s.secretKey },
  });

/** Writes and deletes a small object under `prefix`. Throws with the storage's message. */
export async function checkAccess(
  s: StorageAccess,
  prefix: string,
): Promise<void> {
  const s3 = client(s);
  const key = [prefix, `.zill-check-${randomBytes(6).toString('hex')}`]
    .filter(Boolean)
    .join('/');
  try {
    await s3.send(
      new PutObjectCommand({ Bucket: s.bucket, Key: key, Body: 'zill' }),
    );
    await s3.send(new DeleteObjectCommand({ Bucket: s.bucket, Key: key }));
  } finally {
    s3.destroy();
  }
}

/** Pre-signed links to these files of a backup, valid 15 minutes, in their order. */
export async function downloadLinks(
  s: StorageAccess,
  key: string,
  files: readonly BackupFile[],
) {
  const s3 = client(s);
  try {
    const links = await Promise.all(
      files.map((file) =>
        getSignedUrl(
          s3,
          new GetObjectCommand({ Bucket: s.bucket, Key: `${key}/${file}` }),
          {
            expiresIn: LINK_SECONDS,
          },
        ),
      ),
    );
    return { links, expiresInSeconds: LINK_SECONDS };
  } finally {
    s3.destroy();
  }
}

/**
 * Deletes backups' files from the storage, 1000 objects a request, S3's
 * limit. Throws when the storage refused any of them.
 */
export async function deleteBackups(
  s: StorageAccess,
  keys: string[],
): Promise<void> {
  const objects = keys.flatMap((key) =>
    BACKUP_FILES.map((file) => ({ Key: `${key}/${file}` })),
  );
  if (!objects.length) return;
  const s3 = client(s);
  try {
    for (let i = 0; i < objects.length; i += 1000) {
      const { Errors } = await s3.send(
        new DeleteObjectsCommand({
          Bucket: s.bucket,
          Delete: { Objects: objects.slice(i, i + 1000) },
        }),
      );
      if (Errors?.length)
        throw new Error(
          `The storage did not delete ${Errors.length} file(s): ${Errors[0].Code ?? 'error'} on ${Errors[0].Key ?? '?'}`,
        );
    }
  } finally {
    s3.destroy();
  }
}

/** The object prefix of a new backup: <prefix>/<team>/<instance id>/<UTC time>. */
export function backupKey(
  prefix: string,
  teamId: string,
  instanceId: string,
  at = new Date(),
) {
  const stamp = at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  return [prefix, teamId, instanceId, stamp].filter(Boolean).join('/');
}
