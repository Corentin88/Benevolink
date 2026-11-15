import { Module } from '@nestjs/common';
import { ProfilService } from './profil.service';
import { ProfilController } from './profil.controller';
import { AddressModule } from 'src/address/address.module';

@Module({
  imports: [AddressModule],
  controllers: [ProfilController],
  providers: [ProfilService],
})
export class ProfilModule {}
