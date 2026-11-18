import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { SkillCategoryService } from './skill_category.service';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { CreateSkillCategoryDto } from './dto/create-skill_category.dto';
import { UpdateSkillCategoryDto } from './dto/update-skill_category.dto';

/**
 * Catégories de mission (lot 6b). Lecture : tout compte connecté (choix de la catégorie d'une
 * mission par l'organisateur). Création, archivage, suppression : administrateurs.
 */
@Roles(user_role.admin)
@Controller()
export class SkillCategoryController {
  constructor(private readonly skillCategoryService: SkillCategoryService) {}

  @Roles(user_role.admin, user_role.volunteer)
  @Get('skill_category')
  findAll() {
    return this.skillCategoryService.findAll();
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Get('skill_category/:name')
  findOne(@Param('name') name: string) {
    return this.skillCategoryService.findOne(name);
  }

  @Post('admin/create-skill_category')
  create(@Body() dto: CreateSkillCategoryDto) {
    return this.skillCategoryService.create(dto);
  }

  @Patch('admin/update-skill_category/:name')
  update(@Param('name') name: string, @Body() dto: UpdateSkillCategoryDto) {
    return this.skillCategoryService.update(name, dto);
  }

  @Delete('admin/delete-skill_category/:name')
  remove(@Param('name') name: string) {
    return this.skillCategoryService.remove(name);
  }
}
