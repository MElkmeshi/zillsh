import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  NotFoundException,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiPage, sendPage } from '../../common/pagination.js';
import { CurrentUser } from '../auth/guards.js';
import type { Membership } from '../teams/entities.js';
import { MANAGERS } from '../teams/roles.js';
import {
  CurrentMembership,
  TeamGuard,
  TeamRoles,
} from '../teams/team.guard.js';
import type { User } from '../users/user.entity.js';
import { BackupsService } from './backups.service.js';
import {
  BackupDto,
  BackupsQuery,
  DownloadDto,
  QueuedRunDto,
  RestoreDto,
} from './dto.js';
import { BACKUP_FILES, type BackupFile } from './storage.js';

@ApiTags('backups')
@ApiCookieAuth()
@ApiNotFoundResponse({ description: 'Not in your team' })
@ApiParam({ name: 'teamId', type: String, format: 'uuid' })
@Controller('teams/:teamId')
@UseGuards(TeamGuard)
export class BackupsController {
  constructor(private readonly backups: BackupsService) {}

  @Get('backups')
  @ApiPage(BackupDto, 'Newest first. `q` searches the source host name')
  async list(
    @CurrentMembership() me: Membership,
    @Query() query: BackupsQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BackupDto[]> {
    const { rows, total } = await this.backups.list(me.teamId, query);
    return sendPage(res, rows, total);
  }

  @Get('instances/:instanceId/backups')
  @ApiPage(BackupDto, "The instance's backups, newest first")
  async listOfInstance(
    @CurrentMembership() me: Membership,
    @Param('instanceId') instanceId: string,
    @Query() query: BackupsQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BackupDto[]> {
    const { rows, total } = await this.backups.listOfInstance(
      me.teamId,
      instanceId,
      query,
    );
    return sendPage(res, rows, total);
  }

  @Post('instances/:instanceId/backups')
  @HttpCode(202)
  @TeamRoles(...MANAGERS)
  @ApiAcceptedResponse({
    type: BackupDto,
    description:
      'The queued backup, to the storage the instance picked, else the default',
  })
  @ApiConflictResponse({
    description:
      "The instance has no storage (it follows the default and the team has none), its storage isn't ready, or the instance is neither running nor stopped",
  })
  @ApiForbiddenResponse()
  backUp(
    @CurrentMembership() me: Membership,
    @CurrentUser() user: User,
    @Param('instanceId') instanceId: string,
  ): Promise<BackupDto> {
    return this.backups.backUp(me.teamId, instanceId, user.id);
  }

  @Post('backups/:backupId/restore')
  @HttpCode(202)
  @TeamRoles('owner')
  @ApiAcceptedResponse({ type: QueuedRunDto })
  @ApiConflictResponse({
    description:
      "Not finished, its storage isn't ready (being removed, say), another instance's backup into a production instance, an instance without a database, or an update or settings change on its way",
  })
  @ApiForbiddenResponse()
  restore(
    @CurrentMembership() me: Membership,
    @CurrentUser() user: User,
    @Param('backupId', ParseUUIDPipe) backupId: string,
    @Body() body: RestoreDto,
  ): Promise<QueuedRunDto> {
    return this.backups.restore(
      me.teamId,
      backupId,
      body.instanceId,
      body.confirm,
      user.id,
    );
  }

  @Get('backups/:backupId/download')
  @TeamRoles(...MANAGERS)
  @ApiOkResponse({
    type: DownloadDto,
    description:
      "From its own storage. S3: pre-signed links, valid 15 minutes. SFTP and server folders: the API's paths that stream each file (`streamed`)",
  })
  @ApiConflictResponse({ description: 'Not finished' })
  @ApiForbiddenResponse()
  download(
    @CurrentMembership() me: Membership,
    @Param('backupId', ParseUUIDPipe) backupId: string,
  ): Promise<DownloadDto> {
    return this.backups.download(me.teamId, backupId);
  }

  @Get('backups/:backupId/files/:file')
  @TeamRoles(...MANAGERS)
  @ApiParam({ name: 'file', enum: BACKUP_FILES })
  @ApiProduces('application/octet-stream', 'application/gzip')
  @ApiOkResponse({
    description:
      'An SFTP or server folder backup\'s file, streamed from its storage through the API (Content-Disposition: attachment; filename="<name>-<UTC time>-<file>")',
  })
  @ApiConflictResponse({
    description: 'Not finished, or on S3, whose links `…/download` gives',
  })
  @ApiServiceUnavailableResponse({
    description: 'The storage could not be read; the message says why',
  })
  @ApiForbiddenResponse()
  async file(
    @CurrentMembership() me: Membership,
    @Param('backupId', ParseUUIDPipe) backupId: string,
    @Param('file') file: string,
    @Res() res: Response,
  ): Promise<void> {
    if (!(BACKUP_FILES as readonly string[]).includes(file))
      throw new NotFoundException(
        'A backup has database.dump and filestore.tar.gz',
      );
    await this.backups.file(me.teamId, backupId, file as BackupFile, res);
  }
}
