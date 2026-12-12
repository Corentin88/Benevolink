import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaModule } from 'src/karma/karma.module';
import { ApplicationController } from './application.controller';
import { ApplicationService } from './application.service';
import { ApplicationQueryService } from './application-query.service';
import { WaitlistService } from './waitlist.service';
import { WithdrawalService } from './withdrawal.service';

@Module({
  imports: [ResourceAccessModule, KarmaModule],
  controllers: [ApplicationController],
  providers: [
    ApplicationService,
    WaitlistService,
    WithdrawalService,
    ApplicationQueryService,
  ],
  exports: [
    ApplicationService,
    WaitlistService,
    WithdrawalService,
    ApplicationQueryService,
  ],
})
export class ApplicationModule {}
