import { Module } from '@nestjs/common';
import { ClubService } from './club.service';
import { ClubMembershipService } from './club-membership.service';
import { ClubController } from './club.controller';
import { AddressModule } from '../address/address.module';
import { DomainModule } from '../domain/domain.module';
import { MediaAssociationModule } from '../media_association/media_association.module';
import { UserModule } from '../user/user.module';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { MailModule } from 'src/mail/mail.module';
import { ClubNotificationService } from './club-notification.service';

@Module({
  imports: [
    AddressModule,
    DomainModule,
    MediaAssociationModule,
    UserModule,
    ResourceAccessModule,
    MailModule,
  ],
  controllers: [ClubController],
  providers: [ClubService, ClubMembershipService, ClubNotificationService],
  exports: [ClubService, ClubMembershipService],
})
export class ClubModule {}
