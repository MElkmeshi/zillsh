import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActivityService } from '../../modules/activity/activity.service.js';
import { AlertsService } from '../../modules/monitoring/alerts.service.js';
import { checkCluster, type CheckResult, TIMING } from '../cluster/checks.js';
import { ClusterClient, ClusterError } from '../cluster/cluster-client.js';
import type { ClusterCheckJob } from '../jobs.js';
import { PlaybookRuns } from './playbook-runs.js';
import { RunLog } from './run-log.js';

/**
 * The cluster.check job (decision 0017, point 9): checks the cluster Zillsh
 * runs in, then records it as ServerBootstrap records a server.
 */
@Injectable()
export class ClusterCheck {
  private readonly logger = new Logger(ClusterCheck.name);
  /** How often and how long it waits. Tests shorten them. */
  timing = TIMING;

  constructor(
    private readonly dataSource: DataSource,
    private readonly runs: PlaybookRuns,
    private readonly client: ClusterClient,
    private readonly alerts: AlertsService,
    private readonly activity: ActivityService,
  ) {}

  async run({ serverId, runId }: ClusterCheckJob): Promise<void> {
    const claimed = await this.runs.claim(runId);
    if (!claimed) return;
    const log = new RunLog((text) =>
      this.dataSource
        .query('UPDATE runs SET log = log || $2 WHERE id = $1', [runId, text])
        .then(() => undefined),
    );
    let result: CheckResult | undefined;
    try {
      result = await checkCluster(
        this.client.connect(),
        runId,
        (line) => log.add(line),
        this.timing,
      );
      // The dashboard and the alerts show a failed run's last such line.
      const { failed, warnings } = result;
      if (failed.length)
        log.add(
          `\nZillsh: ${count(failed.length, 'thing')} to put right, then check again: ${failed.map((message, i) => `${failed.length > 1 ? `${i + 1}. ` : ''}${message}.`).join(' ')}`,
        );
      else
        log.add(
          `\nZillsh: the cluster is ready${warnings.length ? `, with ${count(warnings.length, 'warning')} above` : ''}.`,
        );
    } catch (error) {
      const known = error instanceof ClusterError;
      if (!known)
        this.logger.error(
          `cluster.check for run ${runId} failed: ${(error as Error).message}`,
        );
      log.add(
        `\nZillsh: ${known ? error.message : "the check itself failed. The API's log says why"}.`,
      );
    }
    await log.close();
    const ok = result !== undefined && !result.failed.length;
    await this.runs.finish(runId, {
      ok,
      unreachable: false,
      result: result?.facts,
    });

    const [servers]: [{ name: string; team_id: string }[], number] =
      await this.dataSource.query(
        `UPDATE servers SET status = $2, facts = COALESCE($3::jsonb, facts)
         WHERE id = $1 RETURNING name, team_id`,
        [
          serverId,
          ok ? 'ready' : 'failed',
          ok ? JSON.stringify(result?.facts) : null,
        ],
      );
    const server = servers[0];
    if (!server) return; // gone: no team to tell
    const teamId = server.team_id;
    await this.activity.changed(teamId, { kind: 'server', id: serverId });
    if (ok) await this.alerts.succeeded({ kind: 'server_ready', serverId });
    else await this.alerts.runFailed(runId);
    const outcome = ok ? 'succeeded' : 'failed';
    await this.activity.record({
      teamId,
      kind: `server.bootstrap_${outcome}`,
      message: `Check of cluster ${server.name} ${outcome}`,
      link: `/teams/${teamId}/servers/${serverId}`,
      serverId,
      actorId: claimed.actorId,
    });
  }
}

const count = (n: number, what: string) => `${n} ${what}${n > 1 ? 's' : ''}`;
