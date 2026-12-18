import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource, Repository } from 'typeorm';
import { ActivityService } from '../../modules/activity/activity.service.js';
import {
  PROVIDER_NAMES,
  ProviderError,
} from '../../modules/integrations/cloud-provider.js';
import { IntegrationsService } from '../../modules/integrations/integrations.service.js';
import { AlertsService } from '../../modules/monitoring/alerts.service.js';
import { SecretBox } from '../../modules/secrets/secret-box.js';
import { Run, Server } from '../../modules/servers/entities.js';
import { ENGINE_QUEUE } from '../engine.module.js';
import {
  SERVER_BOOTSTRAP,
  type ServerBootstrapJob,
  type ServerCreateJob,
} from '../jobs.js';
import { HOST } from '../ssh/rules.js';
import { SshExec } from '../ssh/ssh-exec.js';
import { fingerprint } from '../ssh/ssh-tools.js';
import { cloudConfig } from './cloud-config.js';
import { PlaybookRuns } from './playbook-runs.js';
import { RunLog } from './run-log.js';

/** A step that failed, in words safe to log and show. */
class StepFailed extends Error {}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
/** "10 minutes", or "2 seconds" under a minute. */
const duration = (ms: number) =>
  ms < 60_000
    ? `${Math.ceil(ms / 1000)} second${ms > 1000 ? 's' : ''}`
    : `${Math.round(ms / 60_000)} minutes`;

/**
 * The server.create job (M23): creates a server's firewall and machine at its
 * provider, waits until the machine runs with a public IPv4 address and SSH
 * answers with the host key Zillsh made, then queues the bootstrap as adding a
 * server does. Each step is a line of the run's log, and goes on from what is
 * recorded: a firewall or machine whose id is recorded is never created again,
 * and one gone at the provider fails the run rather than being replaced.
 */
@Injectable()
export class ServerCreate {
  private readonly logger = new Logger(ServerCreate.name);
  /** How often and how long it waits. Tests shorten them. */
  timing = { pollMs: 3000, runningMs: 10 * 60_000, sshMs: 5 * 60_000 };

  constructor(
    @InjectRepository(Server) private readonly servers: Repository<Server>,
    private readonly dataSource: DataSource,
    private readonly runs: PlaybookRuns,
    private readonly secrets: SecretBox,
    private readonly integrations: IntegrationsService,
    private readonly ssh: SshExec,
    @InjectQueue(ENGINE_QUEUE) private readonly queue: Queue,
    private readonly alerts: AlertsService,
    private readonly activity: ActivityService,
  ) {}

  async run({ serverId, runId }: ServerCreateJob): Promise<void> {
    const claimed = await this.runs.claim(runId);
    if (!claimed) return;
    const server = await this.servers.findOneBy({ id: serverId });
    const log = new RunLog((text) =>
      this.dataSource
        .query('UPDATE runs SET log = log || $2 WHERE id = $1', [runId, text])
        .then(() => undefined),
    );
    let ok = false;
    try {
      if (!server?.provider)
        throw new StepFailed('this server is not one Zillsh creates');
      await this.create(server, log);
      ok = true;
    } catch (error) {
      const known =
        error instanceof StepFailed || error instanceof ProviderError;
      if (!known)
        // Messages from here never hold the token or a key: those stay in this job.
        this.logger.error(
          `server.create for run ${runId} failed: ${(error as Error).message}`,
        );
      log.add(`Zillsh: ${(error as Error).message}`);
    }
    await log.close();
    await this.runs.finish(runId, { ok, unreachable: false });
    if (!server) return; // gone: no team to tell

    if (ok) return this.queueBootstrap(server, claimed.actorId);
    await this.servers.update(serverId, { status: 'failed' });
    await this.activity.changed(server.teamId, {
      kind: 'server',
      id: serverId,
    });
    await this.alerts.runFailed(runId);
    await this.activity.record({
      teamId: server.teamId,
      kind: 'server.create_failed',
      message: `Creation of server ${server.name}${server.provider ? ` at ${PROVIDER_NAMES[server.provider]}` : ''} failed`,
      link: `/teams/${server.teamId}/servers/${serverId}`,
      serverId,
      actorId: claimed.actorId,
    });
  }

  /** The steps. Throws StepFailed or ProviderError, prefixed with the step, on the first that fails. */
  private async create(server: Server, log: RunLog): Promise<void> {
    const kind = server.provider!;
    const name = PROVIDER_NAMES[kind];
    let step = `reading the team's ${name} token`;
    const fail = (error: unknown): never => {
      if (error instanceof StepFailed) throw error;
      throw new StepFailed(`${step} failed: ${(error as Error).message}`);
    };
    const { provider, token } = await this.integrations
      .provider(server.teamId, kind)
      .catch(fail);
    log.add(
      `Zillsh: creating server ${server.name} at ${name}: ${server.size} in ${server.region}, Ubuntu 24.04.`,
    );

    let firewallId = server.providerFirewallId;
    let machineId = server.providerId;
    const createFirewall = async () => {
      step = 'creating the firewall';
      log.add(
        `Zillsh: creating the firewall ${server.name}, which lets in only SSH (22), HTTP (80) and HTTPS (443).`,
      );
      firewallId = await provider
        .createFirewall(token, server.name, machineId)
        .catch(fail);
      // Recorded before anything else: a retry never creates a second one.
      await this.servers.update(server.id, { providerFirewallId: firewallId });
      log.add(`Zillsh: ${name} created the firewall ${firewallId}.`);
    };

    if (firewallId)
      log.add(`Zillsh: the firewall ${firewallId} exists already.`);
    else if (provider.firewallFirst) await createFirewall();

    if (machineId) log.add(`Zillsh: the machine ${machineId} exists already.`);
    else {
      step = 'creating the machine';
      log.add(
        "Zillsh: creating the machine, with Zillsh's key for root and the host key Zillsh made.",
      );
      if (!server.hostPrivateKey || !server.hostKey)
        fail(new Error('the host key Zillsh made for it is missing'));
      const userData = cloudConfig({
        authorizedKey: server.publicKey,
        hostPrivateKey: this.secrets.decrypt(server.hostPrivateKey!),
        hostPublicKey: server.hostKey!,
      });
      machineId = await provider
        .createMachine(token, {
          name: server.name,
          region: server.region ?? '',
          size: server.size ?? '',
          userData,
          firewallId,
        })
        .catch(fail);
      // Recorded before anything else: a retry never creates a second one.
      // The host key's private half is on the machine now, and no longer kept here.
      await this.servers.update(server.id, {
        providerId: machineId,
        hostPrivateKey: null,
      });
      log.add(`Zillsh: ${name} created the machine ${machineId}.`);
    }
    if (!firewallId) await createFirewall();

    step = 'waiting for the machine to run';
    log.add(
      'Zillsh: waiting for the machine to run with a public IPv4 address.',
    );
    const host = await this.until(this.timing.runningMs, async () => {
      const state = await provider.machine(token, machineId!).catch(fail);
      if (!state)
        fail(
          new Error(
            `${name} has no machine ${machineId} any more. Zillsh doesn't create another: remove this server, and create a new one.`,
          ),
        );
      return state!.running && state!.ipv4 ? state!.ipv4 : null;
    }).catch(fail);
    if (!host)
      fail(
        new Error(
          `it didn't run with a public IPv4 address within ${duration(this.timing.runningMs)}`,
        ),
      );
    if (host!.length > 253 || !HOST.test(host!))
      fail(new Error(`${name} gave an address Zillsh can't use`));
    await this.servers.update(server.id, { host: host! });
    log.add(`Zillsh: the machine runs, at ${host}.`);

    step = 'waiting for SSH';
    await this.waitForSsh(server, host!, log, fail);
  }

  /** Until SSH answers as the server's user with the host key Zillsh made. */
  private async waitForSsh(
    server: Server,
    host: string,
    log: RunLog,
    fail: (error: unknown) => never,
  ): Promise<void> {
    const hostKey = server.hostKey!;
    log.add(
      `Zillsh: waiting for SSH to answer with the host key Zillsh made, ${fingerprint(hostKey)}.`,
    );
    let last = '';
    const answered = await this.until(this.timing.sshMs, async () => {
      const { exitCode, stderr } = await this.ssh.run(
        {
          host,
          port: server.port,
          user: server.sshUser,
          privateKey: this.secrets.decrypt(server.privateKey), // in memory only
          hostKey,
        },
        ['true'],
        { timeoutMs: 30_000 },
      );
      if (exitCode === 0) return true;
      last =
        stderr
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .pop() ?? '';
      return null;
    }).catch(fail);
    if (!answered)
      fail(
        new Error(
          `SSH didn't answer with that host key within ${duration(this.timing.sshMs)}${last ? `. Last: ${last}` : ''}`,
        ),
      );
    log.add(`Zillsh: SSH answers as ${server.sshUser}.`);
  }

  /** Calls `check` until it gives a value, every pollMs, for at most `ms`: then null. */
  private async until<T>(
    ms: number,
    check: () => Promise<T | null>,
  ): Promise<T | null> {
    const end = Date.now() + ms;
    for (;;) {
      const value = await check();
      if (value !== null) return value;
      if (Date.now() >= end) return null;
      await sleep(this.timing.pollMs);
    }
  }

  /** As POST …/bootstrap does: a queued server_bootstrap run, and its job. */
  private async queueBootstrap(
    server: Server,
    actorId: string | null,
  ): Promise<void> {
    const run = await this.dataSource.transaction(async (manager) => {
      await manager.update(Server, server.id, { status: 'bootstrapping' });
      return manager.save(
        manager.create(Run, {
          serverId: server.id,
          playbook: 'server_bootstrap',
          status: 'queued',
          createdBy: actorId,
        }),
      );
    });
    const job: ServerBootstrapJob = { serverId: server.id, runId: run.id };
    try {
      await this.queue.add(SERVER_BOOTSTRAP, job, {
        jobId: run.id,
        attempts: 1,
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
    } catch {
      await this.dataSource.query(
        `UPDATE runs SET status = 'failed', finished_at = now(), log = $2 WHERE id = $1`,
        [run.id, 'Could not queue the job. Is Redis running?\n'],
      );
      await this.servers.update(server.id, { status: 'failed' });
    }
    await this.activity.changed(server.teamId, {
      kind: 'server',
      id: server.id,
    });
    await this.activity.record({
      teamId: server.teamId,
      kind: 'server.bootstrap_queued',
      message: `Bootstrap of server ${server.name} queued`,
      link: `/teams/${server.teamId}/servers/${server.id}`,
      serverId: server.id,
      actorId,
    });
  }
}
