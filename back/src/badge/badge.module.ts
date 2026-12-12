import { BadgeAdminController } from './badge-admin.controller';
import { BadgeAdminService } from './badge-admin.service';
import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaModule } from 'src/karma/karma.module';
import { BadgeController } from './badge.controller';
import { BadgeService } from './badge.service';
import { ReputationQueryService } from './reputation-query.service';

@Module({
  imports: [ResourceAccessModule, KarmaModule],
  controllers: [BadgeController, BadgeAdminController],
  providers: [BadgeService, ReputationQueryService, BadgeAdminService],
  exports: [BadgeService, ReputationQueryService],
})
export class BadgeModule {}
