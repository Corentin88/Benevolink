import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { skill_status, user_role } from 'prisma/generated/prisma/enums';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { SkillService } from './skill.service';

class AdminSkillQueryDto {
  @IsOptional()
  @IsEnum(skill_status)
  status?: skill_status;
}

class SetSkillStatusDto {
  @IsIn([skill_status.approved, skill_status.rejected])
  status: typeof skill_status.approved | typeof skill_status.rejected;
}

class SkillNameDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;
}

class MergeSkillDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  into: string;
}

@Controller('skill')
export class SkillController {
  constructor(private readonly skillService: SkillService) {}

  /** Suggestions (compétences publiées uniquement), utilisateur connecté, 20 résultats maximum. */
  @Get()
  search(@Query('q') q?: string) {
    return this.skillService.search(typeof q === 'string' ? q : '');
  }
}

/** Validation du catalogue de compétences (admin uniquement). */
@Roles(user_role.admin)
@Controller('admin/skills')
export class AdminSkillController {
  constructor(private readonly skillService: SkillService) {}

  @Get()
  list(@Query() query: AdminSkillQueryDto) {
    return this.skillService.adminList(query.status);
  }

  @Post()
  create(@Body() body: SkillNameDto) {
    return this.skillService.createApproved(body.name);
  }

  @Patch(':name/status')
  setStatus(@Param('name') name: string, @Body() body: SetSkillStatusDto) {
    return this.skillService.setStatus(name, body.status);
  }

  @Post(':name/merge')
  merge(@Param('name') name: string, @Body() body: MergeSkillDto) {
    return this.skillService.merge(name, body.into);
  }
}
