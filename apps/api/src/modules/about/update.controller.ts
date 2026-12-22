import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/guards.js';
import type { User } from '../users/user.entity.js';
import {
  RequestZillshUpdateDto,
  ZillshUpdateDto,
  ZillshUpdateRequestDto,
} from './dto.js';
import { UpdateService } from './update.service.js';

@ApiTags('about')
@ApiCookieAuth()
@Controller('about/update')
export class UpdateController {
  constructor(private readonly updates: UpdateService) {}

  @Get()
  @ApiOkResponse({
    type: ZillshUpdateDto,
    description:
      "Zillsh's own update, for any signed-in user: the running version, the newest release and whether it is newer, whether this install can update itself, whether you may, and the updater's last status. The newest release and the status are shown to the first account and to owners and admins of any team only",
  })
  state(@CurrentUser() user: User): Promise<ZillshUpdateDto> {
    return this.updates.state(user.id);
  }

  @Post()
  @HttpCode(202)
  @ApiAcceptedResponse({
    type: ZillshUpdateRequestDto,
    description:
      "Update: request.json, written for the host updater, which starts on it within seconds. Follow it in GET /about/update's status. The update restarts Zillsh",
  })
  @ApiBadRequestResponse({
    description:
      'version is not a vX.Y.Z, not the newest release the last check found, or not newer than the running version; or no release is known yet',
  })
  @ApiForbiddenResponse({
    description: 'Only the first account may update Zillsh',
  })
  @ApiConflictResponse({
    description:
      "This install has no updater or runs on Kubernetes, where helm upgrade updates it (updatable is false), an update is running, or one was asked for and the updater hasn't started it yet",
  })
  request(
    @CurrentUser() user: User,
    @Body() body: RequestZillshUpdateDto,
  ): Promise<ZillshUpdateRequestDto> {
    return this.updates.request(user.id, body.version);
  }
}
