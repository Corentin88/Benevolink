import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Put,
  Req,
} from '@nestjs/common';
import { ProfilService } from 'src/profil/profil.service';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { CreateProfilDto } from 'src/profil/dto/create-profil.dto';
import { UpdateProfilDto } from 'src/profil/dto/update-profil.dto';
import {
  ReplaceDomainsDto,
  ReplaceSkillsDto,
} from 'src/profil/dto/profile-interests.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

/** Les routes « me » portent toujours sur le compte connecté (aucun identifiant client). */
@Controller('profil')
export class ProfilController {
  constructor(private readonly profilService: ProfilService) {}

  @Roles(user_role.admin, user_role.volunteer)
  @Post()
  create(
    @Body() createProfilDto: CreateProfilDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.profilService.create(req.user.userId, createProfilDto);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Get('me')
  getMyProfil(@Req() req: AuthenticatedRequest) {
    return this.profilService.findOneByOwnerId(req.user.userId);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Get('me/skills')
  getMySkills(@Req() req: AuthenticatedRequest) {
    return this.profilService.findMySkills(req.user.userId);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Put('me/skills')
  replaceMySkills(
    @Req() req: AuthenticatedRequest,
    @Body() body: ReplaceSkillsDto,
  ) {
    return this.profilService.replaceMySkills(req.user.userId, body.skills);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Get('me/domains')
  getMyDomains(@Req() req: AuthenticatedRequest) {
    return this.profilService.findMyDomains(req.user.userId);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Put('me/domains')
  replaceMyDomains(
    @Req() req: AuthenticatedRequest,
    @Body() body: ReplaceDomainsDto,
  ) {
    return this.profilService.replaceMyDomains(req.user.userId, body.domains);
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Get('me/missions')
  getMyMissions(@Req() req: AuthenticatedRequest) {
    return this.profilService.findMyMissions(req.user.userId);
  }

  @Roles(user_role.admin)
  @Get()
  async findAll() {
    return this.profilService.findAll();
  }

  @Roles(user_role.admin, user_role.volunteer)
  @Patch('modifyProfil')
  update(
    @Body() updateProfilDto: UpdateProfilDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.profilService.update(req.user.userId, updateProfilDto);
  }

  @Roles(user_role.admin)
  @Patch('admin/:userId')
  updateByAdmin(
    @Param('userId') userId: string,
    @Body() updateProfilDto: UpdateProfilDto,
  ) {
    return this.profilService.update(+userId, updateProfilDto);
  }
}
