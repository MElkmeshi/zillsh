// A team's storages and their default (decision 0011, points 5 and 9),
// checked before anything changes. Pure.
import { ConflictException, type HttpException } from '@nestjs/common';
import type { StorageConflictDto } from './dto.js';
import type { BackupStorage } from './entities.js';

/** A 409 that says why in `code` (StorageConflictDto), with what it found. */
export const storageConflict = (
  code: StorageConflictDto['code'],
  message: string,
  extra: Pick<StorageConflictDto, 'instances' | 'backups'> = {},
) =>
  new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
    ...extra,
  });

/** Whether a new storage becomes the default: the team's first always does, a later one when asked. */
export const becomesDefault = (asked: boolean | undefined, others: number) =>
  others === 0 || asked === true;

/**
 * Why `isDefault` can't change as asked, or null. A team with storages
 * always has a default: the default isn't unset, another one is set.
 */
export function defaultRefusal(
  storage: Pick<BackupStorage, 'isDefault'>,
  isDefault: boolean | undefined,
): HttpException | null {
  if (isDefault === false && storage.isDefault)
    return storageConflict(
      'default',
      'A team with storages always has a default: make another storage the default instead',
    );
  return null;
}

export interface RemovalFacts {
  /** The instances that pick it. */
  pickedBy: { id: string; name: string }[];
  /** The team's other storages. */
  others: number;
  /** The backups it holds, any status. */
  backups: number;
  /** A backup to it, or its own backup_folder run, is queued or running. */
  busy: boolean;
}

/**
 * Why the storage can't be removed (decision 0011, point 9), or null when it
 * can: not while instances pick it, not the default while others exist, and
 * not while it holds backups, unless they are deleted with it.
 */
export function removalRefusal(
  storage: Pick<BackupStorage, 'name' | 'isDefault' | 'status'>,
  facts: RemovalFacts,
  deleteBackups: boolean,
): HttpException | null {
  if (facts.busy || storage.status === 'removing')
    return storageConflict(
      'busy',
      storage.status === 'removing'
        ? `${storage.name} is being removed already`
        : `A backup to ${storage.name}, or its own run, is queued or running: remove it once that finishes`,
    );
  if (facts.pickedBy.length)
    return storageConflict(
      'picked',
      `${facts.pickedBy.map((i) => i.name).join(', ')} ${facts.pickedBy.length === 1 ? 'picks' : 'pick'} ${storage.name}: give ${facts.pickedBy.length === 1 ? 'it' : 'them'} another storage first`,
      { instances: facts.pickedBy },
    );
  if (storage.isDefault && facts.others > 0)
    return storageConflict(
      'default',
      `${storage.name} is the default: make another storage the default first`,
    );
  if (facts.backups > 0 && !deleteBackups)
    return storageConflict(
      'has_backups',
      `${storage.name} holds ${facts.backups} backup${facts.backups === 1 ? '' : 's'}: remove it with deleteBackups to delete ${facts.backups === 1 ? 'it' : 'them'} too`,
      { backups: facts.backups },
    );
  return null;
}
