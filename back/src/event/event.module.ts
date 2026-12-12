import { Module } from '@nestjs/common';
import { EventService } from './event.service';
import { EventLifecycleService } from './event-lifecycle.service';
import { EventController } from './event.controller';
import { DomainModule } from 'src/domain/domain.module';
import { SkillCategoryModule } from 'src/skill_category/skill_category.module';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { ScheduleModule } from 'src/schedule/schedule.module';
import { ApplicationModule } from 'src/application/application.module';
import { KarmaModule } from 'src/karma/karma.module';
import { BadgeModule } from 'src/badge/badge.module';
import { ReviewModule } from 'src/review/review.module';
import { RewardSyncModule } from 'src/reward-sync/reward-sync.module';

@Module({
  imports: [
    DomainModule,
    SkillCategoryModule,
    ResourceAccessModule,
    ScheduleModule,
    ApplicationModule,
    KarmaModule,
    BadgeModule,
    ReviewModule,
    RewardSyncModule,
  ],
  controllers: [EventController],
  providers: [EventService, EventLifecycleService, GeocodingService],
})
export class EventModule {}
