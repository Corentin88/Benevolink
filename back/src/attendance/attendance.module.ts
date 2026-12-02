import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaModule } from 'src/karma/karma.module';
import { BadgeModule } from 'src/badge/badge.module';
import { ReviewModule } from 'src/review/review.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { RewardSyncModule } from 'src/reward-sync/reward-sync.module';

@Module({
  imports: [
    ResourceAccessModule,
    KarmaModule,
    BadgeModule,
    ReviewModule,
    RewardSyncModule,
  ],
  controllers: [AttendanceController],
  providers: [AttendanceService],
})
export class AttendanceModule {}
