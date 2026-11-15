import { Module } from '@nestjs/common';
import { EventService } from './event.service';
import { EventController } from './event.controller';
import { DomainModule } from 'src/domain/domain.module';
import { ClubModule } from 'src/club/club.module';
import { SkillCategoryModule } from 'src/skill_category/skill_category.module';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { TaskModule } from 'src/task/task.module';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';

@Module({
  imports: [
    DomainModule,
    ClubModule,
    SkillCategoryModule,
    TaskModule,
    ResourceAccessModule,
  ],
  controllers: [EventController],
  providers: [EventService, GeocodingService],
})
export class EventModule {}
