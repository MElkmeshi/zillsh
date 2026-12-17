import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecretsModule } from '../secrets/secrets.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { DomainChallenges } from './challenges.js';
import { CloudflareApi } from './cloudflare.js';
import { TeamIntegration } from './entities.js';
import { IntegrationsController } from './integrations.controller.js';
import { IntegrationsService } from './integrations.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([TeamIntegration]),
    TeamsModule,
    SecretsModule,
  ],
  controllers: [IntegrationsController],
  providers: [IntegrationsService, CloudflareApi, DomainChallenges],
  exports: [CloudflareApi, DomainChallenges],
})
export class IntegrationsModule {}
