import { Module } from '@nestjs/common';
import { ClubService } from './club.service';
import { ClubController } from './club.controller';
import { AddressModule } from '../address/address.module';
import { DomainModule } from '../domain/domain.module';
import { MediaAssociationModule } from '../media_association/media_association.module';
import { UserModule } from '../user/user.module';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';

@Module({
  imports: [
    AddressModule,
    DomainModule,
    MediaAssociationModule,
    UserModule,
    ResourceAccessModule,
  ],
  controllers: [ClubController],
  providers: [ClubService],
  exports: [ClubService],
})
export class ClubModule {}
