import { Module } from '@nestjs/common';
import { FeedbackOrganizationService } from './feedback_organization.service';
import { FeedbackOrganizationController } from './feedback_organization.controller';

@Module({
  controllers: [FeedbackOrganizationController],
  providers:   [FeedbackOrganizationService],
})
export class FeedbackOrganizationModule {}