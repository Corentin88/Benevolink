import { Module, forwardRef } from '@nestjs/common';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { AuthModule } from 'src/auth/auth.module';
import { AddressModule } from 'src/address/address.module';
import { AccountSecurityModule } from 'src/auth/account-security/account-security.module';

@Module({
  imports: [forwardRef(() => AuthModule), AddressModule, AccountSecurityModule],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
