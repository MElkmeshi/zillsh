// When an instance takes login links (decision 0012, M22), and what a run
// leaves of its readiness. Pure but for odooDown's query, so the rules are
// unit-tested.
import type { EntityManager } from 'typeorm';
import type { Instance } from '../instances/entities.js';
import { START_FIRST } from '../instances/stopped.js';

export const LOGIN_REFUSALS = [
  'removing',
  'no_database',
  'stopped',
  'busy',
  'not_ready',
] as const;
export type LoginRefusalCode = (typeof LOGIN_REFUSALS)[number];

export const NOT_READY =
  "Available after the instance's next deploy or restart";

/**
 * Why no link can be made now, or null when one can: being removed, no
 * database yet, stopped (its site answers Zillsh's page), Odoo down for a
 * run, or odoo.conf without the login lines. In that order, so the reason
 * names what to do first.
 */
export function loginRefusal(
  instance: Pick<Instance, 'status' | 'currentUpdateId' | 'loginReady'>,
  odooDown: boolean,
): { code: LoginRefusalCode; message: string } | null {
  if (instance.status === 'removing')
    return { code: 'removing', message: 'This instance is being removed' };
  if (!instance.currentUpdateId)
    return {
      code: 'no_database',
      message:
        'This instance has no database yet: log in once an update created it',
    };
  if (instance.status === 'stopped')
    return { code: 'stopped', message: START_FIRST };
  if (odooDown)
    return {
      code: 'busy',
      message:
        'Odoo is restarting for a run on this instance: log in once it finishes',
    };
  if (!instance.loginReady) return { code: 'not_ready', message: NOT_READY };
  return null;
}

/**
 * Whether a running run has Odoo down or restarting: an update or a restore
 * (the instance is creating or updating while one runs), a settings change,
 * or a restart, Stop or Start. Queued runs haven't touched Odoo yet, and
 * backups and domains runs leave it up.
 */
export async function odooDown(
  manager: EntityManager,
  instance: Pick<Instance, 'id' | 'status'>,
): Promise<boolean> {
  if (instance.status === 'creating' || instance.status === 'updating')
    return true;
  const [row] = (await manager.query(
    `SELECT 1 FROM runs r WHERE r.status = 'running' AND r.id IN (
       SELECT run_id FROM updates WHERE instance_id = $1
       UNION ALL SELECT run_id FROM settings_versions WHERE instance_id = $1
       UNION ALL SELECT restart_run_id FROM instances WHERE id = $1)
     LIMIT 1`,
    [instance.id],
  )) as unknown[];
  return row !== undefined;
}

/**
 * login_ready after a run that writes odoo.conf, or null to leave it:
 * - **Success:** the result's `login_ready`, true when the run wrote the
 *   login lines and Odoo answered with them.
 * - **A failed deploy:** false. It doesn't roll back, so it may have written
 *   odoo.conf and Odoo not answered with it, or not have got that far:
 *   links wait for the next deploy or restart that succeeds.
 * - **A failed configure** (a settings change or a restart): unchanged. It
 *   stops before odoo.conf when pip fails, and otherwise puts the previous
 *   odoo.conf back when Odoo doesn't answer.
 */
export function loginReadyAfter(
  playbook: 'instance_deploy' | 'instance_configure',
  outcome: { ok: boolean; result?: Record<string, unknown> },
): boolean | null {
  if (outcome.ok) return outcome.result?.login_ready === true;
  return playbook === 'instance_deploy' ? false : null;
}
