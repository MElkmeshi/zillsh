import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActivityService } from '../../modules/activity/activity.service.js';
import { domainsVars } from '../../modules/instances/domain-rules.js';
import { domainsOf } from '../../modules/instances/domains-store.js';
import { Instance } from '../../modules/instances/entities.js';
import {
  type StopStart,
  statusAfter,
} from '../../modules/instances/stopped.js';
import { instanceLink } from '../../modules/instances/views.js';
import { Server } from '../../modules/servers/entities.js';
import { Team } from '../../modules/teams/entities.js';
import type { InstanceStopStartJob } from '../jobs.js';
import { PlaybookRuns } from './playbook-runs.js';

const WORDS = {
  stop: {
    noun: 'Stop',
    done: 'instance.stopped',
    failed: 'instance.stop_failed',
  },
  start: {
    noun: 'Start',
    done: 'instance.started',
    failed: 'instance.start_failed',
  },
} as const;

/**
 * instance.stop and instance.start (T-089): instance_stop shuts the
 * instance's Odoo down, disables its unit and points its site at Zillsh's 503
 * page; instance_start undoes it. The status changes when the run ends, as
 * statusAfter says; open pages and the team hear either way.
 */
@Injectable()
export class InstanceStopStart {
  constructor(
    private readonly dataSource: DataSource,
    private readonly runs: PlaybookRuns,
    private readonly activity: ActivityService,
  ) {}

  stop(job: InstanceStopStartJob) {
    return this.run('stop', job);
  }

  start(job: InstanceStopStartJob) {
    return this.run('start', job);
  }

  private async run(
    action: StopStart,
    { instanceId, runId }: InstanceStopStartJob,
  ): Promise<void> {
    const claimed = await this.runs.claim(runId);
    if (!claimed) return;
    const db = this.dataSource.manager;
    const instance = await db.findOneBy(Instance, {
      id: instanceId,
      restartRunId: runId,
    });
    const server =
      instance && (await db.findOneBy(Server, { id: instance.serverId }));
    const team =
      instance && (await db.findOneBy(Team, { id: instance.teamId }));
    const skip = async (reason: string) => {
      await this.dataSource.query(
        'UPDATE runs SET log = log || $2 WHERE id = $1',
        [runId, `Zillsh: ${reason}\n`],
      );
      await this.runs.finish(runId, { ok: false, unreachable: false });
      if (instance) await this.ended(action, instance, false, claimed);
    };
    if (!instance || !server || !team)
      return skip(
        `the instance or its server is gone, so this ${action} did not run.`,
      );
    if (instance.status === 'removing')
      return skip(
        `the instance is being removed, so this ${action} did not run.`,
      );

    const domains = await domainsOf(db, instance.id);
    const outcome = await this.runs.execute(
      runId,
      server,
      action === 'stop' ? 'instance_stop' : 'instance_start',
      () => ({
        zill_instance_id: instance.id,
        zill_http_port: instance.httpPort,
        zill_gevent_port: instance.geventPort,
        // Every domain: each one answers the 503 page, or Odoo again.
        ...domainsVars(instance.hostname, domains),
        zill_tls: team.tls,
      }),
    );
    await this.runs.finish(runId, outcome);
    const status = statusAfter(action, outcome, instance.status);
    // Not over a removal queued since: it owns the status now.
    if (status)
      await this.dataSource.query(
        `UPDATE instances SET status = $2 WHERE id = $1 AND status <> 'removing'`,
        [instance.id, status],
      );
    await this.ended(action, instance, outcome.ok, claimed);
  }

  private async ended(
    action: StopStart,
    instance: Instance,
    ok: boolean,
    { actorId }: { actorId: string | null },
  ) {
    const { teamId } = instance;
    const words = WORDS[action];
    await this.activity.changed(teamId, { kind: 'instance', id: instance.id });
    await this.activity.record({
      teamId,
      kind: ok ? words.done : words.failed,
      message: `${words.noun} of ${instance.name} ${ok ? 'succeeded' : 'failed'}`,
      link: instanceLink(teamId, instance.id),
      instanceId: instance.id,
      serverId: instance.serverId,
      actorId,
    });
  }
}
