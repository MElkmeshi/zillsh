import { Module } from '@nestjs/common';
import { EngineModule } from '../../engine/engine.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { AboutController } from './about.controller.js';
import { AboutService } from './about.service.js';
import { UpdateController } from './update.controller.js';
import { UpdateService } from './update.service.js';

@Module({
  imports: [TeamsModule, EngineModule],
  controllers: [AboutController, UpdateController],
  providers: [AboutService, UpdateService],
})
export class AboutModule {}
