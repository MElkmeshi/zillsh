import { ConflictException } from '@nestjs/common';
import type { Server } from './entities.js';

/**
 * Refuses, for the cluster Zillsh runs in, what needs a server reached over
 * SSH. `what` starts the sentence: "Backup folders".
 */
export function refuseCluster(
  server: Pick<Server, 'kind' | 'name'>,
  what: string,
): void {
  if (server.kind === 'cluster')
    throw new ConflictException(
      `${what} need a server Zillsh reaches over SSH, and ${server.name} is a cluster`,
    );
}
