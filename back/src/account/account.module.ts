import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { AccountSecurityModule } from 'src/auth/account-security/account-security.module';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { AccountController } from './account.controller';
import { AccountDeletionModule } from './account-deletion.module';
import { AccountService } from './account.service';

@Module({
  imports: [
    AuthModule,
    AccountSecurityModule,
    ResourceAccessModule,
    AccountDeletionModule,
  ],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
