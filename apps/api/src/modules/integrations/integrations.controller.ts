import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { CloudflareTokenDto, IntegrationDto } from './dto.js';
import { IntegrationsService } from './integrations.service.js';

const NO_TOKEN = 'Not in your team, or the team has no Cloudflare token';

/**
 * The team's integrations (T-104, decision 0012): its Cloudflare token today.
 * Owners and admins only, every route, the list included (403 for developers).
 * No answer holds a token.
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
}
