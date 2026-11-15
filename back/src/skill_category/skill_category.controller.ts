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
import { skill_category } from 'prisma/generated/prisma/client';
import { UpdateSkillCategoryDto } from './dto/update-skill_category.dto';

@Roles(user_role.admin)
@Controller()
export class SkillCategoryController {
  constructor(private readonly skillCategoryService: SkillCategoryService) {}

  @Get('skill_category')
  findAll(): Promise<skill_category[]> {
    return this.skillCategoryService.findAll();
  }

  @Get('skill_category/:name')
  async findOne(@Param('name') name: string): Promise<skill_category> {
    return this.skillCategoryService.findOne(name);
  }

  @Post('admin/create-skill_category')
  async create(
    @Body() createSkillCategoryDto: CreateSkillCategoryDto,
  ): Promise<skill_category> {
    const adminRole = user_role.admin;
    if (adminRole !== user_role.admin) {
      throw new Error('Unauthorized');
    }
    return this.skillCategoryService.create(createSkillCategoryDto);
  }

  @Patch('admin/update-skill_category/:name')
  async update(
    @Param('name') name: string,
    @Body() updateSkillCategoryDto: UpdateSkillCategoryDto,
  ): Promise<skill_category> {
    return this.skillCategoryService.update(name, updateSkillCategoryDto);
  }

  @Delete('admin/delete-skill_category/:name')
  async remove(@Param('name') name: string): Promise<skill_category> {
    return this.skillCategoryService.remove(name);
  }
}
