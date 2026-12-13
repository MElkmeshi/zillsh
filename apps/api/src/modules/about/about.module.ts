import { Module } from '@nestjs/common';
import { EngineModule } from '../../engine/engine.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { AboutController } from './about.controller.js';
import { AboutService } from './about.service.js';

@Module({
  imports: [TeamsModule, EngineModule],
  controllers: [AboutController],
  providers: [AboutService],
})
export class AboutModule {}
