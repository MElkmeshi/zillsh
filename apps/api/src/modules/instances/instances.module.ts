import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EngineModule } from '../../engine/engine.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { MonitoringModule } from '../monitoring/monitoring.module.js';
import { SecretsModule } from '../secrets/secrets.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { CertificateProbe } from './certificate-probe.js';
import { DnsResolver } from './domain-check.js';
import { DomainsController } from './domains.controller.js';
import { DomainsService } from './domains.service.js';
import {
  Domain,
  Instance,
  Repository,
  SettingsVersion,
  Update,
} from './entities.js';
import { InstancesController } from './instances.controller.js';
import { InstancesService } from './instances.service.js';
import { RepositoriesService } from './repositories.service.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';
import { UpdatesService } from './updates.service.js';
import { WebhooksController } from './webhooks.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Instance,
      Repository,
      Update,
      SettingsVersion,
      Domain,
    ]),
    TeamsModule,
    EngineModule,
    SecretsModule,
    ActivityModule,
    MonitoringModule,
  ],
  controllers: [
    InstancesController,
    SettingsController,
    DomainsController,
    WebhooksController,
  ],
  providers: [
    InstancesService,
    RepositoriesService,
    UpdatesService,
    SettingsService,
    DomainsService,
    DnsResolver,
    CertificateProbe,
  ],
  // The engine runs the daily probe (CERTIFICATES_PROBE).
  exports: [CertificateProbe, DnsResolver],
})
export class InstancesModule {}
