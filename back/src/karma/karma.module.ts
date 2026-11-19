import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { KarmaController } from './karma.controller';
import { KarmaService } from './karma.service';

@Module({
  imports: [ResourceAccessModule],
  controllers: [KarmaController],
  providers: [KarmaService],
  exports: [KarmaService],
})
export class KarmaModule {}
