import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Req,
} from '@nestjs/common';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Public } from 'src/utils/decorators/public-decorators';
import { SkillCategoryService } from './skill_category.service';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/enums';
import { CreateSkillCategoryDto } from './dto/create-skill_category.dto';
import { UpdateSkillCategoryDto } from './dto/update-skill_category.dto';

/**
 * Catégories de mission (lots 6b, 6d.4). Lecture publique (référentiel sans donnée personnelle,
 * libellés affichés sur les fiches d'événement). Création, libellé, archivage, suppression et
 * journal : administrateurs.
 */
@Roles(user_role.admin)
@Controller()
export class SkillCategoryController {
  constructor(private readonly skillCategoryService: SkillCategoryService) {}

  @Public()
  @Get('skill_category')
  findAll() {
    return this.skillCategoryService.findAll();
  }

  @Public()
  @Get('skill_category/:name')
  findOne(@Param('name') name: string) {
    return this.skillCategoryService.findOne(name);
  }

  @Get('admin/skill_categories')
  adminList() {
    return this.skillCategoryService.adminList();
  }

  @Get('admin/skill_categories/:name/history')
  history(@Param('name') name: string) {
    return this.skillCategoryService.history(name);
  }

  @Post('admin/create-skill_category')
  create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSkillCategoryDto,
  ) {
    return this.skillCategoryService.create(dto, req.user);
  }

  @Patch('admin/update-skill_category/:name')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('name') name: string,
    @Body() dto: UpdateSkillCategoryDto,
  ) {
    return this.skillCategoryService.update(name, dto, req.user);
  }

  @Delete('admin/delete-skill_category/:name')
  remove(@Req() req: AuthenticatedRequest, @Param('name') name: string) {
    return this.skillCategoryService.remove(name, req.user);
  }
}
