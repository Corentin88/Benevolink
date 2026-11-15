import { Module } from '@nestjs/common';
import { TaskPresetService } from './task_preset.service';
import { TaskPresetController } from './task_preset.controller';
import { SkillCategoryModule } from 'src/skill_category/skill_category.module';

@Module({
  imports: [SkillCategoryModule],
  controllers: [TaskPresetController],
  providers: [TaskPresetService],
})
export class TaskPresetModule {}
