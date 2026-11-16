import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { MailModule } from 'src/mail/mail.module';
import { ScheduleController } from './schedule.controller';
import { ScheduleService } from './schedule.service';
import { ReconfirmationService } from './reconfirmation.service';
import { ScheduleNotificationService } from './schedule-notification.service';

@Module({
  imports: [ResourceAccessModule, MailModule],
  controllers: [ScheduleController],
  providers: [
    ScheduleService,
    ReconfirmationService,
    ScheduleNotificationService,
  ],
  exports: [ReconfirmationService, ScheduleNotificationService],
})
export class ScheduleModule {}
