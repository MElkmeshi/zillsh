import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiParam,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiPage, PageQuery, sendPage } from '../../common/pagination.js';
import { CurrentUser } from '../auth/guards.js';
import type { Membership } from '../teams/entities.js';
import { MANAGERS } from '../teams/roles.js';
import {
  CurrentMembership,
  TeamGuard,
  TeamRoles,
} from '../teams/team.guard.js';
import type { User } from '../users/user.entity.js';
import {
  BootstrapDto,
  CreateServerDto,
  EditServerDto,
  NewServerDto,
  RemovedServerDto,
  RemoveServerDto,
  RunDto,
  RunSummaryDto,
  ScannedHostKeyDto,
  ServerDto,
  ServersQuery,
  ServerSummaryDto,
} from './dto.js';
import { ServersService } from './servers.service.js';

@ApiTags('servers')
@ApiCookieAuth()
@ApiNotFoundResponse({ description: 'Not in your team' })
@ApiParam({ name: 'teamId', type: String, format: 'uuid' })
@Controller('teams/:teamId/servers')
@UseGuards(TeamGuard)
export class ServersController {
  constructor(private readonly servers: ServersService) {}

  @Get()
  @ApiPage(ServerSummaryDto, 'By name. `q` searches the name and the host')
  async list(
    @CurrentMembership() me: Membership,
    @Query() query: ServersQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ServerSummaryDto[]> {
    const { rows, total } = await this.servers.list(me.teamId, query);
    return sendPage(res, rows, total);
  }

  @Post()
  @TeamRoles(...MANAGERS)
  @ApiCreatedResponse({
    type: ServerDto,
    description: 'The new server, with the public key to install on it',
  })
  @ApiForbiddenResponse()
  create(
    @CurrentMembership() me: Membership,
    @Body() body: NewServerDto,
  ): Promise<ServerDto> {
    return this.servers.create(me.teamId, body);
  }

  @Post('create')
  @TeamRoles(...MANAGERS)
  @ApiCreatedResponse({
    type: ServerDto,
    description:
      'Creating a server at a provider (M23): the server, `creating`, with its server_create run queued as latestRun. Zillsh made its key pair and its host key, trusted from the start. The run creates the firewall (in: 22, 80, 443) and the machine (Ubuntu 24.04), waits until it runs with a public IPv4 address, recorded as host, and until SSH answers as root with that host key, then queues the bootstrap. If it fails, the server is `failed`, and POST …/bootstrap retries it from where it stopped, never creating a second machine',
  })
  @ApiBadRequestResponse({
    description:
      'provider is not hetzner or digitalocean, name is not a host name, region or size are not a provider id',
  })
  @ApiConflictResponse({
    description:
      'The team has no token for the provider ("Connect Hetzner first, in Settings → Integrations"), or has a server of that name, ignoring case',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'The provider has no such region, or no such size there with at least 2 GB of memory ("DigitalOcean has no size s-1vcpu-1gb with at least 2 GB of memory in fra1"), or it failed: why, in plain words',
  })
  @ApiServiceUnavailableResponse({ description: 'The job could not be queued' })
  @ApiForbiddenResponse()
  createAtProvider(
    @CurrentMembership() me: Membership,
    @Body() body: CreateServerDto,
  ): Promise<ServerDto> {
    return this.servers.createAtProvider(me.teamId, me.userId, body);
  }

  @Get(':serverId')
  @ApiOkResponse({ type: ServerDto })
  get(
    @CurrentMembership() me: Membership,
    @Param('serverId', ParseUUIDPipe) serverId: string,
  ): Promise<ServerDto> {
    return this.servers.get(me.teamId, serverId);
  }

  @Patch(':serverId')
  @TeamRoles(...MANAGERS)
  @ApiOkResponse({
    type: ServerDto,
    description:
      'The server. A new host, port or user clears its trusted host key and makes it `new`: scan, confirm the fingerprint and bootstrap it again. Until then nothing runs on it',
  })
  @ApiBadRequestResponse({
    description:
      'A field breaks the rules of adding a server, or "This server" or a cluster was given anything but a name',
  })
  @ApiConflictResponse({
    description:
      'A run is queued or running, or another server of the team has that name',
  })
  @ApiForbiddenResponse()
  edit(
    @CurrentMembership() me: Membership,
    @Param('serverId', ParseUUIDPipe) serverId: string,
    @Body() body: EditServerDto,
  ): Promise<ServerDto> {
    return this.servers.edit(me.teamId, serverId, body, me.userId);
  }

  @Post(':serverId/host-key/scan')
  @HttpCode(200)
  @TeamRoles(...MANAGERS)
  @ApiOkResponse({
    type: ScannedHostKeyDto,
    description: 'The fingerprint of the host key the server offers',
  })
  @ApiUnprocessableEntityResponse({
    description: 'The server could not be reached; the message says why',
  })
  @ApiConflictResponse({ description: 'It is a cluster: it has no host key' })
  @ApiForbiddenResponse()
  scanHostKey(
    @CurrentMembership() me: Membership,
    @Param('serverId', ParseUUIDPipe) serverId: string,
  ): Promise<ScannedHostKeyDto> {
    return this.servers.scanHostKey(me.teamId, serverId);
  }

  @Post(':serverId/bootstrap')
  @HttpCode(202)
  @TeamRoles(...MANAGERS)
  @ApiAcceptedResponse({
    type: RunDto,
    description:
      'The queued run. For a server Zillsh created at a provider whose creation has not succeeded yet, retries the creation instead: a server_create run, from where the last one stopped (the server is `creating` again). For a cluster, checks it again: a cluster_check run',
  })
  @ApiConflictResponse({
    description: 'A run is active, or the fingerprint does not match',
  })
  @ApiForbiddenResponse()
  bootstrap(
    @CurrentMembership() me: Membership,
    @CurrentUser() user: User,
    @Param('serverId', ParseUUIDPipe) serverId: string,
    @Body() body: BootstrapDto,
  ): Promise<RunDto> {
    return this.servers.bootstrap(
      me.teamId,
      serverId,
      user.id,
      body.fingerprint,
    );
  }

  @Get(':serverId/runs')
  @ApiPage(RunSummaryDto, 'Newest first. `q` searches the playbook')
  async listRuns(
    @CurrentMembership() me: Membership,
    @Param('serverId', ParseUUIDPipe) serverId: string,
    @Query() query: PageQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RunSummaryDto[]> {
    const { rows, total } = await this.servers.listRuns(
      me.teamId,
      serverId,
      query,
    );
    return sendPage(res, rows, total);
  }

  @Get(':serverId/runs/:runId')
  @ApiQuery({
    name: 'logOffset',
    type: Number,
    required: false,
  })
  @ApiOkResponse({ type: RunDto })
  getRun(
    @CurrentMembership() me: Membership,
    @Param('serverId', ParseUUIDPipe) serverId: string,
    @Param('runId', ParseUUIDPipe) runId: string,
    @Query('logOffset') logOffset?: string,
  ): Promise<RunDto> {
    return this.servers.getRun(
      me.teamId,
      serverId,
      runId,
      Math.max(0, Number.parseInt(logOffset ?? '0', 10) || 0),
    );
  }

  @Delete(':serverId')
  @HttpCode(204)
  @TeamRoles(...MANAGERS)
  @ApiBody({ type: RemoveServerDto, required: false })
  @ApiNoContentResponse({ description: 'Removed, without deleteMachine' })
  @ApiOkResponse({
    type: RemovedServerDto,
    description:
      'Removed, with deleteMachine: what became of the machine and its firewall at the provider. The server is removed from Zillsh whatever the provider answered',
  })
  @ApiBadRequestResponse({
    description:
      'deleteMachine for a server Zillsh did not create at a provider',
  })
  @ApiConflictResponse({
    description:
      'A run is queued or running, instances are on it, or a server folder backup storage lives on it',
  })
  @ApiForbiddenResponse()
  async remove(
    @CurrentMembership() me: Membership,
    @Param('serverId', ParseUUIDPipe) serverId: string,
    @Body() body: RemoveServerDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RemovedServerDto | void> {
    const removed = await this.servers.remove(
      me.teamId,
      serverId,
      body?.deleteMachine === true,
    );
    if (!removed) return;
    res.status(200);
    return removed;
  }
}
