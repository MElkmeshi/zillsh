import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityModule } from '../../modules/activity/activity.module.js';
import { BackupsModule } from '../../modules/backups/backups.module.js';
import { Backup, BackupStorage } from '../../modules/backups/entities.js';
import { CertificateProbe } from '../../modules/instances/certificate-probe.js';
import { DnsResolver } from '../../modules/instances/domain-check.js';
import { IntegrationsModule } from '../../modules/integrations/integrations.module.js';
import { LoginKeys } from '../../modules/login-links/login-keys.js';
import { MonitoringModule } from '../../modules/monitoring/monitoring.module.js';
import { SecretsModule } from '../../modules/secrets/secrets.module.js';
import {
  Domain,
  Instance,
  Repository,
  SettingsVersion,
  Update,
} from '../../modules/instances/entities.js';
import { Run, Server } from '../../modules/servers/entities.js';
import { EngineModule } from '../engine.module.js';
import { ClusterInstances } from '../cluster/cluster-instances.js';
import { MetricsCollector } from '../metrics/metrics-collector.js';
import { SizesCollector } from '../metrics/sizes-collector.js';
import { EngineProcessor } from './engine.processor.js';
import {
  BackupExport,
  BackupSchedule,
  InstanceBackup,
  InstanceRestore,
} from './backup-jobs.js';
import { BackupFolder } from './backup-folder.js';
import { ClusterCheck } from './cluster-check.js';
import { InstanceConfigure } from './instance-configure.js';
import { InstanceDomains } from './instance-domains.js';
import { InstanceRemove, InstanceUpdate } from './instance-jobs.js';
import { InstanceStopStart } from './instance-stop-start.js';
import { PlaybookRuns } from './playbook-runs.js';
import { ServerBootstrap } from './server-bootstrap.js';
import { ServerCreate } from './server-create.js';
import { StaleRuns } from './stale-runs.js';

/**
 * Job processing and the startup sweep. AppModule loads this only when
 * ZILL_ENGINE_WORKERS is not "false" (see workersEnabled()).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Server,
      Run,
      Instance,
      Repository,
      Update,
      SettingsVersion,
      Domain,
      Backup,
      BackupStorage,
    ]),
    EngineModule,
    SecretsModule,
    MonitoringModule,
    BackupsModule,
    ActivityModule,
    // The zones of a team's Cloudflare token, at each domains run and update;
    // the providers and their tokens, to create servers (M23).
    IntegrationsModule,
  ],
  providers: [
    EngineProcessor,
    PlaybookRuns,
    ClusterInstances,
    ServerBootstrap,
    ServerCreate,
    ClusterCheck,
    InstanceUpdate,
    InstanceRemove,
    InstanceConfigure,
    InstanceStopStart,
    InstanceDomains,
    // The api's daily expiry probe, which InstanceDomains runs.
    CertificateProbe,
    DnsResolver,
    // Zillsh's login key: its public half goes to every deploy and configure.
    LoginKeys,
    InstanceBackup,
    InstanceRestore,
    BackupExport,
    BackupSchedule,
    BackupFolder,
    StaleRuns,
    MetricsCollector,
    SizesCollector,
  ],
  exports: [
    ClusterInstances,
    ServerBootstrap,
    ServerCreate,
    ClusterCheck,
    InstanceUpdate,
    InstanceRemove,
    InstanceConfigure,
    InstanceStopStart,
    InstanceDomains,
    CertificateProbe,
    InstanceBackup,
    InstanceRestore,
    BackupExport,
    BackupSchedule,
    BackupFolder,
    StaleRuns,
    MetricsCollector,
    SizesCollector,
  ],
})
export class EngineWorkersModule {}
