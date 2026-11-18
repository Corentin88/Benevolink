import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaModule } from 'src/karma/karma.module';
import { BadgeController } from './badge.controller';
import { BadgeService } from './badge.service';

@Module({
  imports: [ResourceAccessModule, KarmaModule],
  controllers: [BadgeController],
  providers: [BadgeService],
  exports: [BadgeService],
})
export class BadgeModule {}
