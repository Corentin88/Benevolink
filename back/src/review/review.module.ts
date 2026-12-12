import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { ReviewAdminController, ReviewController } from './review.controller';
import { ReviewModerationService } from './review-moderation.service';
import { ReviewService } from './review.service';
import { ReviewQueryService } from './review-query.service';

@Module({
  imports: [ResourceAccessModule],
  controllers: [ReviewController, ReviewAdminController],
  providers: [ReviewService, ReviewQueryService, ReviewModerationService],
  exports: [ReviewService, ReviewQueryService],
})
export class ReviewModule {}
