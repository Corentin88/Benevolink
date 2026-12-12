import { Module } from '@nestjs/common';
import { MailModule } from 'src/mail/mail.module';
import { AccountSecurityService } from './account-security.service';

/** Vérification d'adresse et réinitialisation du mot de passe (jetons à usage unique). */
@Module({
  imports: [MailModule],
  providers: [AccountSecurityService],
  exports: [AccountSecurityService],
})
export class AccountSecurityModule {}
