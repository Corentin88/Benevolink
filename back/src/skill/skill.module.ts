import { Module } from '@nestjs/common';
import { SkillService } from './skill.service';
import { AdminSkillController, SkillController } from './skill.controller';

@Module({
  controllers: [SkillController, AdminSkillController],
  providers: [SkillService],
  exports: [SkillService],
})
export class SkillModule {}
