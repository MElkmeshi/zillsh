// How each domain of a run is proven (decision 0012, M21): through Cloudflare's
// DNS when the team's Cloudflare token can see its zone, otherwise over HTTP.
// The engine asks at each domains run and update, before it writes vars.json.
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Challenge } from '../instances/entities.js';
import { SecretBox } from '../secrets/secret-box.js';
import type { Team } from '../teams/entities.js';
import {
  CloudflareApi,
  CloudflareError,
  NO_ANSWER,
  zoneOf,
} from './cloudflare.js';
import { TeamIntegration } from './entities.js';

export interface RunChallenges {
  /** Each domain's challenge, by name. */
  challenges: Record<string, Challenge>;
  /** The decrypted token, only when some domain is `cloudflare`: for vars.json alone. */
  token: string | null;
}

@Injectable()
export class DomainChallenges {
  constructor(
    private readonly dataSource: DataSource,
    private readonly secrets: SecretBox,
    private readonly cloudflare: CloudflareApi,
  ) {}

  /**
   * Lists the zones of the team's Cloudflare token now. A domain that is a
   * zone or ends in `.<zone>` is `cloudflare`, the others `http`. Without
   * Let's Encrypt or a token, every one is `http`; if the listing fails too,
   * and `log` says why. Never logs or throws the token.
   */
  async forRun(
    team: Pick<Team, 'id' | 'tls'>,
    names: string[],
    log: (line: string) => void,
  ): Promise<RunChallenges> {
    const http: RunChallenges = {
      challenges: Object.fromEntries(names.map((n) => [n, 'http'])),
      token: null,
    };
    if (team.tls !== 'letsencrypt') return http;
    const integration = await this.dataSource.manager.findOneBy(
      TeamIntegration,
      { teamId: team.id, kind: 'cloudflare' },
    );
    if (!integration) return http;
    const token = this.secrets.decrypt(integration.token);
    let zones: string[];
    try {
      zones = await this.cloudflare.listZones(token);
    } catch (error) {
      const why = error instanceof CloudflareError ? error.message : NO_ANSWER;
      log(
        `Zillsh: the Cloudflare token's zones could not be listed (${why}), so every domain is proven over HTTP in this run.`,
      );
      return http;
    }
    const dns = names.filter((n) => zoneOf(n, zones) !== null);
    if (!dns.length) return http;
    log(`Zillsh: proven through Cloudflare's DNS: ${dns.join(', ')}.`);
    return {
      challenges: Object.fromEntries(
        names.map((n) => [n, dns.includes(n) ? 'cloudflare' : 'http']),
      ),
      token,
    };
  }
}
