import { Module } from '@nestjs/common';
import { FeedbackOrganizationService } from './feedback_organization.service';
import { FeedbackOrganizationController } from './feedback_organization.controller';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';

@Module({
  imports: [ResourceAccessModule],
  controllers: [FeedbackOrganizationController],
  providers:   [FeedbackOrganizationService],
})
export class FeedbackOrganizationModule {}