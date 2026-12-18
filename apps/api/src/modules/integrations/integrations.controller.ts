import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Membership } from '../teams/entities.js';
import { MANAGERS } from '../teams/roles.js';
import {
  CurrentMembership,
  TeamGuard,
  TeamRoles,
} from '../teams/team.guard.js';
import { PROVIDER_KINDS, type ProviderKind } from './cloud-provider.js';
import {
  CloudflareTokenDto,
  IntegrationDto,
  ProviderTokenDto,
  RegionDto,
  SizeDto,
} from './dto.js';
import { IntegrationsService } from './integrations.service.js';

const NO_TOKEN = 'Not in your team, or the team has no Cloudflare token';
const NO_PROVIDER_TOKEN =
  'Not in your team, or the team has no token for that provider';
const PROVIDER_PARAM = { name: 'provider', enum: PROVIDER_KINDS };
/** 400 for anything but hetzner or digitalocean. */
const PROVIDER_PIPE = new ParseEnumPipe(
  Object.fromEntries(PROVIDER_KINDS.map((kind) => [kind, kind])),
);

/**
 * The team's integrations (T-104, decision 0012): its Cloudflare token, and
 * from M23 its Hetzner and DigitalOcean tokens with their regions and sizes.
 * Owners and admins only, every route, the list included (403 for
 * developers). No answer holds a token.
 */
@ApiTags('integrations')
@ApiCookieAuth()
@ApiNotFoundResponse({ description: 'Not in your team' })
@ApiForbiddenResponse({ description: 'Developers' })
@ApiParam({ name: 'teamId', type: String, format: 'uuid' })
@Controller('teams/:teamId/integrations')
@UseGuards(TeamGuard)
@TeamRoles(...MANAGERS)
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get()
  @ApiOkResponse({
    type: [IntegrationDto],
    description: 'By kind; empty without any. Never the tokens',
  })
  list(@CurrentMembership() me: Membership): Promise<IntegrationDto[]> {
    return this.integrations.list(me.teamId);
  }

  @Put('cloudflare')
  @ApiOkResponse({
    type: IntegrationDto,
    description:
      "Adds or replaces the team's Cloudflare token, once Cloudflare accepts it (tokens/verify) and lists its zones. Stored encrypted. From the next domains run or update, the team's domains in those zones get their certificates through Cloudflare's DNS",
  })
  @ApiBadRequestResponse({
    description:
      'token is not printable characters without spaces, or longer than 255',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'The test failed, nothing was stored: "Cloudflare refused the token", "Cloudflare didn\'t answer", "Cloudflare answered with HTTP 503", "Cloudflare is limiting requests: try again in a few minutes" or "Cloudflare\'s answer wasn\'t understood"',
  })
  setCloudflare(
    @CurrentMembership() me: Membership,
    @Body() body: CloudflareTokenDto,
  ): Promise<IntegrationDto> {
    return this.integrations.setCloudflare(me.teamId, body.token);
  }

  @Post('cloudflare/test')
  @HttpCode(200)
  @ApiOkResponse({
    type: IntegrationDto,
    description:
      'Calls tokens/verify, then lists the zones, and records both: testError null and the zones when it passed, else why and no zones',
  })
  @ApiNotFoundResponse({ description: NO_TOKEN })
  testCloudflare(@CurrentMembership() me: Membership): Promise<IntegrationDto> {
    return this.integrations.testCloudflare(me.teamId);
  }

  @Delete('cloudflare')
  @HttpCode(204)
  @ApiNoContentResponse({
    description:
      "Removed. The team's domains go back to the HTTP check at their next run. Their certificates stay until they expire or are renewed: the daily check still renews those proven through Cloudflare, over HTTP",
  })
  @ApiNotFoundResponse({ description: NO_TOKEN })
  removeCloudflare(@CurrentMembership() me: Membership): Promise<void> {
    return this.integrations.removeCloudflare(me.teamId);
  }

  // The providers (M23), after Cloudflare's own paths, which they never shadow.

  @Put(':provider')
  @ApiParam(PROVIDER_PARAM)
  @ApiOkResponse({
    type: IntegrationDto,
    description:
      "Adds or replaces the team's token for the provider, once the provider accepts it (Hetzner: GET /locations; DigitalOcean: GET /account). Stored encrypted. The team can then create servers there",
  })
  @ApiBadRequestResponse({
    description:
      'provider is not hetzner or digitalocean, or token is not printable characters without spaces, or longer than 255',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'The test failed, nothing was stored: "Hetzner refused the token", "DigitalOcean didn\'t answer", "Hetzner answered with HTTP 503", "DigitalOcean is limiting requests: try again in a few minutes" or "Hetzner\'s answer wasn\'t understood"',
  })
  setProvider(
    @CurrentMembership() me: Membership,
    @Param('provider', PROVIDER_PIPE) provider: ProviderKind,
    @Body() body: ProviderTokenDto,
  ): Promise<IntegrationDto> {
    return this.integrations.setProvider(me.teamId, provider, body.token);
  }

  @Post(':provider/test')
  @HttpCode(200)
  @ApiParam(PROVIDER_PARAM)
  @ApiOkResponse({
    type: IntegrationDto,
    description:
      'Asks the provider to check the token again, and records the result: testError null when it passed, else why',
  })
  @ApiNotFoundResponse({ description: NO_PROVIDER_TOKEN })
  testProvider(
    @CurrentMembership() me: Membership,
    @Param('provider', PROVIDER_PIPE) provider: ProviderKind,
  ): Promise<IntegrationDto> {
    return this.integrations.testProvider(me.teamId, provider);
  }

  @Delete(':provider')
  @HttpCode(204)
  @ApiParam(PROVIDER_PARAM)
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiNotFoundResponse({ description: NO_PROVIDER_TOKEN })
  @ApiConflictResponse({
    description:
      'Servers created through it still exist: "Remove the 2 servers created through Hetzner first"',
  })
  removeProvider(
    @CurrentMembership() me: Membership,
    @Param('provider', PROVIDER_PIPE) provider: ProviderKind,
  ): Promise<void> {
    return this.integrations.removeProvider(me.teamId, provider);
  }

  @Get(':provider/regions')
  @ApiParam(PROVIDER_PARAM)
  @ApiOkResponse({
    type: [RegionDto],
    description:
      "The provider's regions machines can be created in, asked of it now, in its order. DigitalOcean's closed regions are left out",
  })
  @ApiNotFoundResponse({ description: NO_PROVIDER_TOKEN })
  @ApiUnprocessableEntityResponse({
    description: 'The provider failed: why, in plain words',
  })
  regions(
    @CurrentMembership() me: Membership,
    @Param('provider', PROVIDER_PIPE) provider: ProviderKind,
  ): Promise<RegionDto[]> {
    return this.integrations.regions(me.teamId, provider);
  }

  @Get(':provider/regions/:region/sizes')
  @ApiParam(PROVIDER_PARAM)
  @ApiParam({ name: 'region', type: String, example: 'fsn1' })
  @ApiOkResponse({
    type: [SizeDto],
    description:
      'The sizes on sale in the region with at least 2 GB of memory, cheapest first, asked of the provider now. Sold out, closed and deprecated sizes are left out. Each runs Ubuntu 24.04',
  })
  @ApiNotFoundResponse({
    description: `${NO_PROVIDER_TOKEN}, or the provider has no such region`,
  })
  @ApiUnprocessableEntityResponse({
    description: 'The provider failed: why, in plain words',
  })
  sizes(
    @CurrentMembership() me: Membership,
    @Param('provider', PROVIDER_PIPE) provider: ProviderKind,
    @Param('region') region: string,
  ): Promise<SizeDto[]> {
    return this.integrations.sizes(me.teamId, provider, region);
  }
}
