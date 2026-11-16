import { Module } from '@nestjs/common';
import { ProfilService } from './profil.service';
import { ProfilController } from './profil.controller';
import { AddressModule } from 'src/address/address.module';
import { SkillModule } from 'src/skill/skill.module';

@Module({
  imports: [AddressModule, SkillModule],
  controllers: [ProfilController],
  providers: [ProfilService],
})
export class ProfilModule {}
