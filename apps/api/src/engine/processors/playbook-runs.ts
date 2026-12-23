import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SecretBox } from '../../modules/secrets/secret-box.js';
import type { Server } from '../../modules/servers/entities.js';
import { AnsibleRunner } from '../ansible/ansible-runner.js';
import {
  ClusterInstances,
  ClusterUnreachable,
} from '../cluster/cluster-instances.js';
import { ClusterError } from '../cluster/cluster-client.js';
import { CheckFailed } from '../cluster/pods.js';
import { serverTarget } from '../ssh/server-target.js';
import { RunLog } from './run-log.js';
import { StepSignal } from './step-signal.js';

/** ansible-playbook's exit code when a host is unreachable, a wrong host key included. */
export const EXIT_UNREACHABLE = 4;

export interface PlaybookOutcome {
  ok: boolean;
  unreachable: boolean;
  result?: Record<string, unknown>;
}

/**
 * The steps every job shares: claim a queued run, run one playbook against
 * the run's server with its output appended to the run's log, then record
 * how the run ended.
 */
@Injectable()
export class PlaybookRuns {
  private readonly logger = new Logger(PlaybookRuns.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly runner: AnsibleRunner,
    private readonly secrets: SecretBox,
    private readonly clusters: ClusterInstances,
  ) {}

  /**
   * Starts a run only if it is still queued, so a job never runs twice.
   * Returns who queued it (the actor of the activity it records), or null
   * when it was not queued.
   */
  async claim(runId: string): Promise<{ actorId: string | null } | null> {
    const [rows]: [{ created_by: string | null }[], number] =
      await this.dataSource.query(
        `UPDATE runs SET status = 'running', started_at = now()
         WHERE id = $1 AND status = 'queued' RETURNING created_by`,
        [runId],
      );
    return rows.length ? { actorId: rows[0].created_by } : null;
  }

  /**
   * Runs the playbook. Never throws: anything that goes wrong is written to
   * the log and reported as a failure. `prepare` may add lines to the log
   * first and returns the playbook's variables; it runs inside the same guard.
   * `onStep` is called when the current task changes, at most every 3 s, once
   * the log holding its header is stored. For an instance in a cluster, the
   * same playbook is carried out there instead, with the same outcome.
   */
  async execute(
    runId: string,
    server: Server,
    playbook: string,
    prepare: (
      log: (line: string) => void,
    ) => Promise<Record<string, unknown>> | Record<string, unknown>,
    { onStep }: { onStep?: () => void } = {},
  ): Promise<PlaybookOutcome> {
    const log = new RunLog((text) =>
      this.dataSource
        .query('UPDATE runs SET log = log || $2 WHERE id = $1', [runId, text])
        .then(() => undefined),
    );
    // Flush first: a page that refetches on the signal must find the new step in the log.
    const step =
      onStep &&
      new StepSignal(() => void log.flush().then(onStep, () => undefined));
    let outcome: PlaybookOutcome;
    try {
      const vars = await prepare((line) => log.add(line));
      const onLine = (line: string) => {
        log.add(line);
        step?.line(line);
      };
      if (server.kind === 'cluster')
        outcome = {
          ok: true,
          unreachable: false,
          result: await this.clusters.run(runId, playbook, vars, onLine),
        };
      else {
        const result = await this.runner.run({
          target: serverTarget(server, this.secrets),
          playbook,
          vars,
          onLine,
        });
        outcome = {
          ok: result.ok,
          unreachable: result.exitCode === EXIT_UNREACHABLE,
          result: result.result,
        };
      }
    } catch (error) {
      const { message } = error as Error;
      const unreachable = error instanceof ClusterUnreachable;
      if (
        unreachable ||
        error instanceof ClusterError ||
        error instanceof CheckFailed
      ) {
        // As Ansible prints a failed task: alerts and the dashboard read those.
        const lines = message.split('\n');
        log.add(
          `fatal: [cluster]: FAILED! => ${JSON.stringify({ msg: lines.length > 1 ? lines : message })}`,
        );
      } else {
        // Messages from here never contain keys: they only reach the runner.
        this.logger.error(`${playbook} for run ${runId} failed: ${message}`);
        log.add(`Zillsh could not run the playbook: ${message}`);
      }
      outcome = { ok: false, unreachable };
    }
    step?.close();
    await log.close();
    return outcome;
  }

  async finish(runId: string, outcome: PlaybookOutcome): Promise<void> {
    await this.dataSource.query(
      `UPDATE runs SET status = $2, result = $3::jsonb, finished_at = now() WHERE id = $1`,
      [
        runId,
        outcome.ok ? 'success' : 'failed',
        outcome.ok && outcome.result ? JSON.stringify(outcome.result) : null,
      ],
    );
  }
}
