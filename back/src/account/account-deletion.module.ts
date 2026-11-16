import { Module } from '@nestjs/common';
import { MailModule } from 'src/mail/mail.module';
import { AccountDeletionService } from './account-deletion.service';

/** Sans dépendance vers Auth/User : utilisable par le compte et par l'administration. */
@Module({
  imports: [MailModule],
  providers: [AccountDeletionService],
  exports: [AccountDeletionService],
})
export class AccountDeletionModule {}
