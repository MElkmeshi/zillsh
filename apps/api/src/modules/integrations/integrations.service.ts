import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SecretBox } from '../secrets/secret-box.js';
import { CloudflareApi, CloudflareError } from './cloudflare.js';
import type { IntegrationDto } from './dto.js';
import { TeamIntegration } from './entities.js';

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

/**
 * A team's integrations (T-104, decision 0012): today its Cloudflare token.
 * Every query is scoped to the team. The token is encrypted at rest, never
 * returned, logged or put in an error.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly secrets: SecretBox,
    private readonly cloudflare: CloudflareApi,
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
    const test = await this.test(token);
    if (test.testError) throw new UnprocessableEntityException(test.testError);
    await this.dataSource.query(
      `INSERT INTO team_integrations (team_id, kind, token, tested_at, test_error, zones)
       VALUES ($1, 'cloudflare', $2, now(), NULL, $3::jsonb)
       ON CONFLICT (team_id, kind) DO UPDATE
       SET token = EXCLUDED.token, tested_at = now(), test_error = NULL,
           zones = EXCLUDED.zones, added_at = now()`,
      [teamId, this.secrets.encrypt(token), JSON.stringify(test.zones)],
    );
    return toDto(await this.find(teamId));
  }

  /** Test: tokens/verify, then the zones, both recorded. 200 whether or not it passed. */
  async testCloudflare(teamId: string): Promise<IntegrationDto> {
    const integration = await this.find(teamId);
    const test = await this.test(this.secrets.decrypt(integration.token));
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
    return toDto(await this.find(teamId));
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

  private async find(teamId: string): Promise<TeamIntegration> {
    const integration = await this.dataSource.manager.findOneBy(
      TeamIntegration,
      { teamId, kind: 'cloudflare' },
    );
    if (!integration) throw new NotFoundException('No Cloudflare token');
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
}
