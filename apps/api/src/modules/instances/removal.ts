// What a removal keeps, takes first and deletes after (decision 0010, point
// 3), checked before anything is stored, and the job that carries it. Pure.
import { BadRequestException, type HttpException } from '@nestjs/common';
import type { InstanceRemoveJob } from '../../engine/jobs.js';
import { conflict } from './conflict.js';
import type { RemoveInstanceDto } from './dto.js';
import type { InstanceStatus } from './entities.js';

export interface RemovalChoices {
  keepDatabase: boolean;
  keepFilestore: boolean;
  finalBackup: boolean;
  deleteBackups: boolean;
}

/** The body's four boxes, each off unless sent as true. */
export const removalChoices = (body: RemoveInstanceDto): RemovalChoices => ({
  keepDatabase: body.keepDatabase === true,
  keepFilestore: body.keepFilestore === true,
  finalBackup: body.finalBackup === true,
  deleteBackups: body.deleteBackups === true,
});

/**
 * Why these choices can't be: a final backup needs a backup storage (the
 * instance's, else the team's default) and a database, and would itself be
 * deleted with deleteBackups. Null when they can.
 */
export function removalRefusal(
  choices: RemovalChoices,
  instance: { hasStorage: boolean; hasDatabase: boolean },
): HttpException | null {
  if (!choices.finalBackup) return null;
  if (choices.deleteBackups)
    return new BadRequestException(
      "finalBackup and deleteBackups can't go together: the final backup would be deleted with the others",
    );
  if (!instance.hasStorage)
    return new BadRequestException(
      'Add a backup storage to the team first: a final backup goes to the default',
    );
  if (!instance.hasDatabase)
    return conflict(
      'no_database',
      'This instance has no database to back up: remove it without a final backup',
    );
  return null;
}

/**
 * The removal's job: its choices only when on, so a removal without any is
 * the job it always was. `statusBefore` is where a failed final backup leaves
 * the instance: as it was, `stopped` included.
 */
export function removalJob(
  instance: { id: string; status: InstanceStatus },
  runId: string,
  choices: RemovalChoices,
  finalBackupId: string | null,
): InstanceRemoveJob {
  return {
    instanceId: instance.id,
    runId,
    ...(choices.keepDatabase && { keepDatabase: true }),
    ...(choices.keepFilestore && { keepFilestore: true }),
    ...(finalBackupId && {
      finalBackupId,
      statusBefore:
        instance.status === 'stopped' || instance.status === 'failed'
          ? instance.status
          : 'running',
    }),
    ...(choices.deleteBackups && { deleteBackups: true }),
  };
}
