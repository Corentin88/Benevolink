import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { ImageAssetController } from './image-asset.controller';
import { ImageAssetService } from './image-asset.service';

/** Logo / couverture d'association et avatar (pipeline d'images commun du module antivirus). */
@Module({
  imports: [ResourceAccessModule],
  controllers: [ImageAssetController],
  providers: [ImageAssetService],
  exports: [ImageAssetService],
})
export class ImageAssetModule {}
