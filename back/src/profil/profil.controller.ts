import { Controller, Get, Post, Body, Patch, Param, Req } from '@nestjs/common';
import { ProfilService } from 'src/profil/profil.service';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { CreateProfilDto } from 'src/profil/dto/create-profil.dto';
import { UpdateProfilDto } from 'src/profil/dto/update-profil.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

@Controller('profil')
export class ProfilController {
  constructor(private readonly profilService: ProfilService) {}

  @Roles(user_role.admin, user_role.organisator, user_role.volunteer)
  @Post()
  create(
    @Body() createProfilDto: CreateProfilDto,
    @Req() req: AuthenticatedRequest,
  ) {
    //Body = données du formulaire, Req = données de la requête
    const userId = req.user.userId; //userId = id de l'utilisateur connecté
    return this.profilService.create(userId, createProfilDto);
  }

  @Roles(user_role.admin, user_role.organisator, user_role.volunteer)
  @Get('me')
  getMyProfil(@Req() req: AuthenticatedRequest) {
    const userId = req.user.userId;
    return this.profilService.findOneByOwnerId(userId);
  }

  @Roles(user_role.admin)
  @Get()
  async findAll() {
    return this.profilService.findAll();
  }

  @Roles(user_role.admin, user_role.organisator, user_role.volunteer)
  @Patch('modifyProfil')
  update(
    @Body() updateProfilDto: UpdateProfilDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user.userId;
    return this.profilService.update(userId, updateProfilDto);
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
