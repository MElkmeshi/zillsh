import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/guards.js';
import type { User } from '../users/user.entity.js';
import { AboutService } from './about.service.js';
import { AboutDto, AboutQueryDto } from './dto.js';

@ApiTags('about')
@ApiCookieAuth()
@Controller('about')
export class AboutController {
  constructor(private readonly about: AboutService) {}

  @Get()
  @ApiOkResponse({
    type: AboutDto,
    description:
      "The About page, for any signed-in user: Zillsh's version and build, how it is installed, what it runs on, the current team's counts and the licenses",
  })
  @ApiNotFoundResponse({ description: 'teamId is not one of your teams' })
  get(
    @CurrentUser() user: User,
    @Query() query: AboutQueryDto,
  ): Promise<AboutDto> {
    return this.about.get(user.id, query.teamId);
  }
}
