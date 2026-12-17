import { Module } from '@nestjs/common';
import { EngineModule } from '../../engine/engine.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { SecretsModule } from '../secrets/secrets.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { LoginKeys } from './login-keys.js';
import { LoginLinksController } from './login-links.controller.js';
import { LoginLinksService } from './login-links.service.js';

@Module({
  imports: [TeamsModule, EngineModule, SecretsModule, ActivityModule],
  controllers: [LoginLinksController],
  providers: [LoginLinksService, LoginKeys],
})
export class LoginLinksModule {}
