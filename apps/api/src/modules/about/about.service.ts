import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { load } from 'js-yaml';
import { DataSource, Repository } from 'typeorm';
import { loadConfig } from '../../config/config.js';
import { loadEngineConfig } from '../../engine/engine.config.js';
import { ENGINE_QUEUE } from '../../engine/engine.module.js';
import { Membership } from '../teams/entities.js';
import type { AboutDto, PackageDto, ServerToolDto } from './dto.js';

/** The app's folder: build-info.json and package.json, beside dist/ or src/. */
export const APP_DIR = join(import.meta.dirname, '../../..');
/** How long Redis or ansible-playbook may take to say their version. */
const TIMEOUT_MS = 5_000;

/** What scripts/build-info.mjs writes at build, as /about uses it. */
export interface BuildInfo {
  version: string;
  commit: string | null;
  builtAt: string | null;
  packages: PackageDto[];
}

/**
 * The About page's facts (T-096): Zillsh's version and build, how it is
 * installed, the versions of what it runs on, the current team's counts, and
 * the licenses. Nothing it returns is a path, a host name or a secret.
 */
@Injectable()
export class AboutService {
  private readonly logger = new Logger(AboutService.name);
  private readonly mode = loadConfig().mode;
  private readonly ansibleDir = loadEngineConfig().ansibleDir;
  // Read once: they change only with an upgrade, which restarts the API.
  private build?: BuildInfo;
  private tools?: ServerToolDto[];
  private ansible?: string;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Membership)
    private readonly memberships: Repository<Membership>,
    @InjectQueue(ENGINE_QUEUE) private readonly queue: Queue,
  ) {}

  async get(userId: string, teamId?: string): Promise<AboutDto> {
    if (teamId && !(await this.memberships.existsBy({ teamId, userId })))
      throw new NotFoundException('Team not found');
    const build = (this.build ??= await readBuildInfo(APP_DIR));
    const [postgres, redis, ansibleCore, counts, serverTools] =
      await Promise.all([
        this.postgresVersion(),
        this.redisVersion(),
        this.ansibleVersion(),
        teamId ? this.counts(teamId) : null,
        this.serverTools(),
      ]);
    return {
      version: build.version,
      commit: build.commit,
      builtAt: build.builtAt ? new Date(build.builtAt) : null,
      mode: this.mode,
      node: process.versions.node,
      postgres,
      redis,
      ansibleCore,
      servers: counts?.servers ?? null,
      instances: counts?.instances ?? null,
      packages: build.packages,
      serverTools,
    };
  }

  private async postgresVersion(): Promise<string> {
    const [row]: { version: string }[] = await this.dataSource.query(
      "SELECT current_setting('server_version') AS version",
    );
    return firstWord(row.version);
  }

  /** From INFO, on the queue's own connection; null when Redis doesn't answer in time. */
  private async redisVersion(): Promise<string | null> {
    try {
      const info = await withTimeout(
        this.queue.getBackend().client.then((client) => client.info()),
      );
      return redisVersionOf(String(info));
    } catch {
      return null;
    }
  }

  /** The hand-kept list beside the roles' pins; empty, logged and read again next time, when it can't be read. */
  private async serverTools(): Promise<ServerToolDto[]> {
    if (this.tools) return this.tools;
    try {
      const yaml = await readFile(
        join(this.ansibleDir, 'server-tools.yml'),
        'utf8',
      );
      return (this.tools = serverToolsOf(load(yaml)));
    } catch (error) {
      this.logger.warn(
        `server-tools.yml: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  private async counts(
    teamId: string,
  ): Promise<{ servers: number; instances: number }> {
    const [row]: { servers: number; instances: number }[] =
      await this.dataSource.query(
        `SELECT (SELECT count(*)::int FROM servers WHERE team_id = $1) AS servers,
                (SELECT count(*)::int FROM instances WHERE team_id = $1) AS instances`,
        [teamId],
      );
    return row;
  }

  /** ansible-playbook's, the one the engine runs; null, and asked again next time, when it can't be run. */
  private async ansibleVersion(): Promise<string | null> {
    if (this.ansible) return this.ansible;
    try {
      const { stdout } = await promisify(execFile)(
        'ansible-playbook',
        ['--version'],
        { timeout: TIMEOUT_MS },
      );
      const version = ansibleVersionOf(stdout);
      if (version) this.ansible = version;
      return version;
    } catch {
      return null;
    }
  }
}

/**
 * The build's facts from build-info.json in the app's folder. Without it, as in
 * a test run, the app's package.json version, which follows Zillsh's, and no
 * commit, date or packages.
 */
export async function readBuildInfo(dir: string): Promise<BuildInfo> {
  const json = async (name: string) =>
    JSON.parse(await readFile(join(dir, name), 'utf8')) as Record<
      string,
      unknown
    >;
  try {
    const info = await json('build-info.json');
    return {
      version: String(info.version),
      commit: typeof info.commit === 'string' ? info.commit : null,
      builtAt: typeof info.builtAt === 'string' ? info.builtAt : null,
      packages: Array.isArray(info.packages)
        ? (info.packages as PackageDto[]).map(({ name, version, license }) => ({
            name,
            version,
            license,
          }))
        : [],
    };
  } catch {
    const { version } = await json('package.json');
    return {
      version: String(version),
      commit: null,
      builtAt: null,
      packages: [],
    };
  }
}

/** "18.7 (Debian 18.7-1.pgdg13+1)" is 18.7. */
export const firstWord = (text: string) => text.trim().split(/\s+/)[0];

/** redis_version from INFO server's lines. */
export function redisVersionOf(info: string): string | null {
  return /^redis_version:(\S+)/m.exec(info)?.[1] ?? null;
}

/** "ansible-playbook [core 2.22.1]", the first line of --version. Its other lines hold paths. */
export function ansibleVersionOf(output: string): string | null {
  return /\[core ([^\]\s]+)\]/.exec(output)?.[1] ?? null;
}

/** server-tools.yml's server_tools, each a name, a license and an https:// link. */
export function serverToolsOf(yaml: unknown): ServerToolDto[] {
  const tools = (yaml as { server_tools?: unknown } | null)?.server_tools;
  if (!Array.isArray(tools)) throw new Error('server_tools is not a list');
  return tools.map((tool: Record<string, unknown>, index) => {
    const { name, license, url } = tool ?? {};
    if (
      typeof name !== 'string' ||
      typeof license !== 'string' ||
      typeof url !== 'string' ||
      !url.startsWith('https://')
    )
      throw new Error(
        `server_tools[${index}] needs a name, a license and an https:// url`,
      );
    return { name, license, url };
  });
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}
