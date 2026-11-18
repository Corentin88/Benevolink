import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaModule } from 'src/karma/karma.module';
import { BadgeModule } from 'src/badge/badge.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  imports: [ResourceAccessModule, KarmaModule, BadgeModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
})
export class AttendanceModule {}
