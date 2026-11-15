import { Module } from '@nestjs/common';
import { SkillCategoryService } from './skill_category.service';
import { SkillCategoryController } from './skill_category.controller';

@Module({
  controllers: [SkillCategoryController],
  providers: [SkillCategoryService],
  exports: [SkillCategoryService],
})
export class SkillCategoryModule {}
