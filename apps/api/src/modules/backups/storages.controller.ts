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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiServiceUnavailableResponse,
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
import {
  ChangeStorageDto,
  NewStorageDto,
  PublicKeyDto,
  RemoveStorageDto,
  StorageConflictDto,
  StorageDto,
  StorageRemovalDto,
  StorageTestDto,
} from './dto.js';
import { BackupStoragesService } from './storages.service.js';

/** The team's backup storages (T-093). Every role reads them; owners and admins change them. No answer holds a secret. */
@ApiTags('backups')
@ApiCookieAuth()
@ApiNotFoundResponse({ description: 'Not in your team' })
@ApiParam({ name: 'teamId', type: String, format: 'uuid' })
@Controller('teams/:teamId/backup-storages')
@UseGuards(TeamGuard)
export class BackupStoragesController {
  constructor(private readonly storages: BackupStoragesService) {}

  @Get()
  @ApiOkResponse({ type: [StorageDto], description: 'By name. Every role' })
  list(@CurrentMembership() me: Membership): Promise<StorageDto[]> {
    return this.storages.list(me.teamId);
  }

  @Post()
  @TeamRoles(...MANAGERS)
  @ApiCreatedResponse({
    type: StorageDto,
    description:
      "The team's first storage is its default. sftp and server_folder get a key of their own (`GET …/public-key`). sftp is `untested` until a test records its host key; server_folder is `setting_up` while its backup_folder run (`runId`) sets the folder up on the server",
  })
  @ApiBadRequestResponse({
    description:
      "Invalid fields, the kind's object missing, or another kind's object given",
  })
  @ApiUnprocessableEntityResponse({
    description: 'S3: the storage refused a test write; the message says why',
  })
  @ApiConflictResponse({
    description:
      "The name is taken; server_folder: the server isn't ready, or holds a backup folder already",
  })
  @ApiForbiddenResponse({ description: 'Developers' })
  create(
    @CurrentMembership() me: Membership,
    @Body() body: NewStorageDto,
  ): Promise<StorageDto> {
    return this.storages.create(me.teamId, body, me.userId);
  }

  @Get(':storageId')
  @ApiOkResponse({ type: StorageDto, description: 'Every role' })
  get(
    @CurrentMembership() me: Membership,
    @Param('storageId', ParseUUIDPipe) id: string,
  ): Promise<StorageDto> {
    return this.storages.get(me.teamId, id);
  }

  @Patch(':storageId')
  @TeamRoles(...MANAGERS)
  @ApiOkResponse({ type: StorageDto })
  @ApiBadRequestResponse({
    description: "Invalid fields, or another kind's object",
  })
  @ApiUnprocessableEntityResponse({
    description: 'S3: the storage refused a test write; nothing changed',
  })
  @ApiConflictResponse({
    type: StorageConflictDto,
    description:
      "code default: isDefault false on the default. has_backups: a server folder's new folder while it holds backups. busy: it is being set up or removed. Without a code: the name is taken",
  })
  @ApiForbiddenResponse({ description: 'Developers' })
  change(
    @CurrentMembership() me: Membership,
    @Param('storageId', ParseUUIDPipe) id: string,
    @Body() body: ChangeStorageDto,
  ): Promise<StorageDto> {
    return this.storages.change(me.teamId, id, body, me.userId);
  }

  @Delete(':storageId')
  @TeamRoles(...MANAGERS)
  @ApiBody({ type: RemoveStorageDto, required: false })
  @ApiOkResponse({ type: StorageRemovalDto })
  @ApiConflictResponse({
    type: StorageConflictDto,
    description:
      'code picked: instances pick it (`instances`). default: the default while other storages exist. has_backups: it holds backups (`backups`) without deleteBackups. busy: a backup to it, or its own run, is queued or running, or it is being removed',
  })
  @ApiServiceUnavailableResponse({
    description:
      'S3, SFTP: the storage refused to delete the backups, so nothing was removed',
  })
  @ApiForbiddenResponse({ description: 'Developers' })
  remove(
    @CurrentMembership() me: Membership,
    @Param('storageId', ParseUUIDPipe) id: string,
    // A DELETE may come without a body.
    @Body() body: RemoveStorageDto = {},
  ): Promise<StorageRemovalDto> {
    return this.storages.remove(me.teamId, id, body, me.userId);
  }

  @Post(':storageId/test')
  @HttpCode(200)
  @TeamRoles(...MANAGERS)
  @ApiOkResponse({
    type: StorageTestDto,
    description:
      'Writes and removes a test object or folder, from Zillsh itself. An SFTP storage without a recorded host key records the one it finds, if the test succeeds with it',
  })
  @ApiConflictResponse({
    type: StorageConflictDto,
    description: 'code busy: a server folder being set up or removed',
  })
  @ApiForbiddenResponse({ description: 'Developers' })
  test(
    @CurrentMembership() me: Membership,
    @Param('storageId', ParseUUIDPipe) id: string,
  ): Promise<StorageTestDto> {
    return this.storages.test(me.teamId, id);
  }

  @Get(':storageId/public-key')
  @ApiOkResponse({
    type: PublicKeyDto,
    description:
      "sftp and server_folder: the storage's own public key. Every role. 404 for s3",
  })
  publicKey(
    @CurrentMembership() me: Membership,
    @Param('storageId', ParseUUIDPipe) id: string,
  ): Promise<PublicKeyDto> {
    return this.storages.publicKey(me.teamId, id);
  }
}
