import { Module } from '@nestjs/common';
import { BadgeModule } from 'src/badge/badge.module';
import { KarmaModule } from 'src/karma/karma.module';
import { ReviewModule } from 'src/review/review.module';
import { RewardSyncService } from './reward-sync.service';

@Module({
  imports: [KarmaModule, BadgeModule, ReviewModule],
  providers: [RewardSyncService],
  exports: [RewardSyncService],
})
export class RewardSyncModule {}
