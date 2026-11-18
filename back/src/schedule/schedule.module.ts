import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { ScheduleController } from './schedule.controller';
import { ScheduleService } from './schedule.service';
import { ReconfirmationService } from './reconfirmation.service';

@Module({
  imports: [ResourceAccessModule],
  controllers: [ScheduleController],
  providers: [ScheduleService, ReconfirmationService],
  exports: [ReconfirmationService],
})
export class ScheduleModule {}
