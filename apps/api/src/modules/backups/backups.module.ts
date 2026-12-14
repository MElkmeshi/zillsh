import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EngineModule } from '../../engine/engine.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { SecretsModule } from '../secrets/secrets.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { BackupsController } from './backups.controller.js';
import { BackupsService } from './backups.service.js';
import { Backup, BackupStorage } from './entities.js';
import { BackupStoragesController } from './storages.controller.js';
import { BackupStoragesService } from './storages.service.js';
import { BackupStores } from './stores.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([BackupStorage, Backup]),
    TeamsModule,
    EngineModule,
    SecretsModule,
    ActivityModule,
  ],
  controllers: [BackupsController, BackupStoragesController],
  providers: [BackupsService, BackupStoragesService, BackupStores],
  exports: [BackupsService, BackupStores],
})
export class BackupsModule {}
