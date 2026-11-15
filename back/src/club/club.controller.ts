import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Req,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ClubService } from './club.service';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { CreateClubDto } from './dto/create-club.dto';
import { UpdateClubDto } from './dto/update-club.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

@Controller('club')
export class ClubController {
  constructor(private readonly clubService: ClubService) {}
  @Roles(user_role.admin, user_role.organisator)
  @Post('create')
  async create(
    @Body() createClubDto: CreateClubDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user.userId;
    return this.clubService.create(createClubDto, userId);
  }
  //affiche tout les clubs
  @Roles(user_role.admin)
  @Get()
  async findAll() {
    return this.clubService.findAll();
  }
  //affiche tout les clubs public
  @Roles(user_role.admin)
  @Get('public')
  async findAllIsPublicTrue() {
    return this.clubService.findAllIsPublicTrue();
  }

  @Roles(user_role.admin)
  @Get('not-public')
  async findAllIsPublicFalse() {
    return this.clubService.findAllIsPublicFalse();
  }

  //affiche les clubs d'un utilisateur
  @Roles(user_role.admin, user_role.organisator)
  @Get('list/:id')
  async findAllByOwner(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: number,
  ) {
    //récupère l'id de l'utilisateur demandeur
    const requestedUserId = +id;
    //récupère le role et l'id de l'utilisateur demandeur
    const { role, userId } = req.user;

    // Un organisateur ne peut voir que sa liste, un admin peut voir toutes les listes
    if (role !== user_role.admin && userId !== requestedUserId) {
      throw new ForbiddenException(
        "Vous n'êtes pas autorisé à voir cette liste",
      );
    }

    const clubs = await this.clubService.findAllByOwner(+id);

    return clubs;
  }
  @Public()
  @Get(':id')
  async findOne(@Param('id') id: number) {
    if (isNaN(id)) {
      throw new BadRequestException("ID n'est pas correct");
    }
    return this.clubService.findOne(+id);
  }
  @Roles(user_role.admin, user_role.organisator)
  @Patch(':id')
  async update(
    @Param('id') id: number,
    @Body() updateClubDto: UpdateClubDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clubService.update(
      +id,
      updateClubDto,
      req.user.userId,
      req.user.role,
    );
  }
  @Roles(user_role.admin, user_role.organisator)
  @Delete(':id')
  async remove(@Param('id') id: number, @Req() req: AuthenticatedRequest) {
    return this.clubService.remove(+id, req.user.userId, req.user.role);
  }
}
