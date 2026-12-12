// A stopped instance (decision 0010, point 2): what it refuses, and the
// status a Stop or Start run leaves. Pure, so the rules are unit-tested.
import { conflict } from './conflict.js';
import type { InstanceStatus } from './entities.js';

/** What the 409 says, with the code `stopped`. */
export const START_FIRST = 'Start the instance first';

/**
 * Refuses, with 409 `stopped`, what would start Odoo or needs it running:
 * updates (a push is skipped instead), settings changes, restarts and the web
 * shell. Backups, restores, domain changes and removal still work.
 */
export function refuseWhileStopped(instance: { status: InstanceStatus }) {
  if (instance.status === 'stopped') throw conflict('stopped', START_FIRST);
}

export type StopStart = 'stop' | 'start';

/**
 * The status a Stop or Start run leaves, from the status it found, or null
 * to leave it as it is.
 * - **Stop:** `stopped` once it succeeded. A failed stop leaves the status,
 *   and Stop can be tried again.
 * - **Start:** `running` once it succeeded. A failed start of a stopped
 *   instance makes it `running` too: instance_start serves Odoo again and
 *   enables the unit before it waits for Odoo, so it is no longer stopped,
 *   and an update or a settings change may fix what keeps Odoo from
 *   answering. A server that could not be reached changed nothing, and a
 *   failed start of an instance that wasn't stopped leaves its status.
 */
export function statusAfter(
  action: StopStart,
  outcome: { ok: boolean; unreachable: boolean },
  found: InstanceStatus,
): 'stopped' | 'running' | null {
  if (action === 'stop') return outcome.ok ? 'stopped' : null;
  if (outcome.ok) return 'running';
  return found === 'stopped' && !outcome.unreachable ? 'running' : null;
}
