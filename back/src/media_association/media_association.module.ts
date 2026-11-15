import { Module } from '@nestjs/common';
import { MediaAssociationService } from './media_association.service';
import { MediaAssociationController } from './media_association.controller';

@Module({
  controllers: [MediaAssociationController],
  providers: [MediaAssociationService],
  exports: [MediaAssociationService],
})
export class MediaAssociationModule {}
