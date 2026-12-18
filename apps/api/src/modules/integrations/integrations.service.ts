import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SecretBox } from '../secrets/secret-box.js';
import {
  type CloudProvider,
  PROVIDER_NAMES,
  ProviderError,
  type ProviderKind,
  type Region,
  type Size,
} from './cloud-provider.js';
import { CloudProviders } from './cloud-providers.js';
import { CloudflareApi, CloudflareError } from './cloudflare.js';
import type { IntegrationDto } from './dto.js';
import { type IntegrationKind, TeamIntegration } from './entities.js';

interface TestResult {
  testError: string | null;
  zones: string[];
}

const toDto = (i: TeamIntegration): IntegrationDto => ({
  kind: i.kind,
  testedAt: i.testedAt,
  testError: i.testError,
  zones: i.zones,
  addedAt: i.addedAt,
});

const NAMES: Record<IntegrationKind, string> = {
  cloudflare: 'Cloudflare',
  ...PROVIDER_NAMES,
};

/** A provider's failure as the answer to a request: 422, with its plain words. */
export const unprocessable = (error: unknown): never => {
  if (error instanceof ProviderError)
    throw new UnprocessableEntityException(error.message);
  throw error;
};

/**
 * A team's integrations (T-104, decision 0012): its Cloudflare token, and
 * from M23 its Hetzner and DigitalOcean tokens. Every query is scoped to the
 * team. A token is encrypted at rest, never returned, logged or put in an
 * error.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly secrets: SecretBox,
    private readonly cloudflare: CloudflareApi,
    private readonly providers: CloudProviders,
  ) {}

  async list(teamId: string): Promise<IntegrationDto[]> {
    return (
      await this.dataSource.manager.find(TeamIntegration, {
        where: { teamId },
        order: { kind: 'ASC' },
      })
    ).map(toDto);
  }

  /** Adds or replaces the token, once it passes the test (422 otherwise, nothing changed). */
  async setCloudflare(teamId: string, token: string): Promise<IntegrationDto> {
    return this.set(teamId, 'cloudflare', token, await this.test(token));
  }

  /** Test: tokens/verify, then the zones, both recorded. 200 whether or not it passed. */
  async testCloudflare(teamId: string): Promise<IntegrationDto> {
    const integration = await this.find(teamId, 'cloudflare');
    const test = await this.test(this.secrets.decrypt(integration.token));
    return this.record(integration, test);
  }

  /**
   * Removes the token. The team's domains go back to the HTTP check at their
   * next run; their certificates stay until they expire or are renewed, and
   * the daily check still renews those proven through Cloudflare (over HTTP).
   */
  async removeCloudflare(teamId: string): Promise<void> {
    const { affected } = await this.dataSource.manager.delete(TeamIntegration, {
      teamId,
      kind: 'cloudflare',
    });
    if (!affected) throw new NotFoundException('No Cloudflare token');
  }

  /** Adds or replaces a provider's token, once the provider accepts it (422 otherwise, nothing changed). */
  async setProvider(
    teamId: string,
    kind: ProviderKind,
    token: string,
  ): Promise<IntegrationDto> {
    return this.set(teamId, kind, token, await this.testWith(kind, token));
  }

  /** Test: the provider checks the token, and the result is recorded. 200 whether or not it passed. */
  async testProvider(
    teamId: string,
    kind: ProviderKind,
  ): Promise<IntegrationDto> {
    const integration = await this.find(teamId, kind);
    const test = await this.testWith(
      kind,
      this.secrets.decrypt(integration.token),
    );
    return this.record(integration, test);
  }

  /** Refused while servers created through it still exist: their machines need it to be deleted. */
  async removeProvider(teamId: string, kind: ProviderKind): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const integration = await manager.findOne(TeamIntegration, {
        where: { teamId, kind },
        lock: { mode: 'pessimistic_write' },
      });
      if (!integration) throw new NotFoundException(`No ${NAMES[kind]} token`);
      const [{ count }] = (await manager.query(
        'SELECT count(*)::int AS count FROM servers WHERE team_id = $1 AND provider = $2',
        [teamId, kind],
      )) as { count: number }[];
      if (count)
        throw new ConflictException(
          `Remove the ${count === 1 ? 'server' : `${count} servers`} created through ${NAMES[kind]} first`,
        );
      await manager.delete(TeamIntegration, integration.id);
    });
  }

  /** The regions machines can be created in, asked of the provider now. */
  async regions(teamId: string, kind: ProviderKind): Promise<Region[]> {
    const { provider, token } = await this.provider(teamId, kind);
    return provider.regions(token).catch(unprocessable);
  }

  /** The sizes on sale in a region with at least 2 GB of memory, cheapest first. 404 for a region the provider doesn't have. */
  async sizes(
    teamId: string,
    kind: ProviderKind,
    region: string,
  ): Promise<Size[]> {
    const { provider, token } = await this.provider(teamId, kind);
    try {
      if (!(await provider.regions(token)).some((r) => r.name === region))
        throw new NotFoundException(`${NAMES[kind]} has no region ${region}`);
      return await provider.sizes(token, region);
    } catch (error) {
      return unprocessable(error);
    }
  }

  /** The provider, and the team's token for it decrypted, in memory only. 404 without a token. */
  async provider(
    teamId: string,
    kind: ProviderKind,
  ): Promise<{ provider: CloudProvider; token: string }> {
    const integration = await this.find(teamId, kind);
    return {
      provider: this.providers.get(kind),
      token: this.secrets.decrypt(integration.token),
    };
  }

  private async set(
    teamId: string,
    kind: IntegrationKind,
    token: string,
    test: TestResult,
  ): Promise<IntegrationDto> {
    if (test.testError) throw new UnprocessableEntityException(test.testError);
    await this.dataSource.query(
      `INSERT INTO team_integrations (team_id, kind, token, tested_at, test_error, zones)
       VALUES ($1, $2, $3, now(), NULL, $4::jsonb)
       ON CONFLICT (team_id, kind) DO UPDATE
       SET token = EXCLUDED.token, tested_at = now(), test_error = NULL,
           zones = EXCLUDED.zones, added_at = now()`,
      [teamId, kind, this.secrets.encrypt(token), JSON.stringify(test.zones)],
    );
    return toDto(await this.find(teamId, kind));
  }

  private async record(
    integration: TeamIntegration,
    test: TestResult,
  ): Promise<IntegrationDto> {
    // Only for the token tested: one replaced meanwhile keeps its own result.
    await this.dataSource.query(
      `UPDATE team_integrations SET tested_at = now(), test_error = $3, zones = $4::jsonb
       WHERE id = $1 AND token = $2`,
      [
        integration.id,
        integration.token,
        test.testError,
        JSON.stringify(test.zones),
      ],
    );
    return toDto(await this.find(integration.teamId, integration.kind));
  }

  private async find(
    teamId: string,
    kind: IntegrationKind,
  ): Promise<TeamIntegration> {
    const integration = await this.dataSource.manager.findOneBy(
      TeamIntegration,
      { teamId, kind },
    );
    if (!integration) throw new NotFoundException(`No ${NAMES[kind]} token`);
    return integration;
  }

  private async test(token: string): Promise<TestResult> {
    try {
      await this.cloudflare.verifyToken(token);
      return { testError: null, zones: await this.cloudflare.listZones(token) };
    } catch (error) {
      if (error instanceof CloudflareError)
        return { testError: error.message, zones: [] };
      throw error;
    }
  }

  private async testWith(
    kind: ProviderKind,
    token: string,
  ): Promise<TestResult> {
    try {
      await this.providers.get(kind).testToken(token);
      return { testError: null, zones: [] };
    } catch (error) {
      if (error instanceof ProviderError)
        return { testError: error.message, zones: [] };
      throw error;
    }
  }
}
