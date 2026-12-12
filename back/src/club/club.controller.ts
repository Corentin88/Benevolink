import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  ForbiddenException,
  HttpCode,
  ParseIntPipe,
} from '@nestjs/common';
import { ClubService } from './club.service';
import { ClubMembershipService } from './club-membership.service';
import type {
  AuthenticatedRequest,
  OptionalAuthRequest,
} from 'src/auth/authenticated-request';
import { CreateClubDto } from './dto/create-club.dto';
import { UpdateClubDto } from './dto/update-club.dto';
import {
  AdminClubQueryDto,
  InviteManagerDto,
  SetClubVerificationDto,
  SuspendClubDto,
  TransferOwnershipDto,
} from './dto/membership.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

/**
 * Routes de gestion ouvertes à tout utilisateur connecté : les droits réels
 * (propriétaire / gestionnaire) sont contrôlés dans le service via ResourceAccessService.
 * Il n'existe pas de rôle « organisateur » : tout compte peut créer une association (adresse
 * vérifiée) et en devenir propriétaire ou gestionnaire.
 */
const ANY_MEMBER = [user_role.admin, user_role.volunteer] as const;

/*
 * Ordre de déclaration : les routes à segments statiques (mine, invitations/…, transfers/…)
 * sont déclarées avant les routes paramétrées (:id) pour éviter toute collision.
 */
@Controller('club')
export class ClubController {
  constructor(
    private readonly clubService: ClubService,
    private readonly membership: ClubMembershipService,
  ) {}

  @Roles(...ANY_MEMBER)
  @Post('create')
  async create(
    @Body() createClubDto: CreateClubDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clubService.create(
      createClubDto,
      req.user.userId,
      req.user.emailVerified,
    );
  }

  /** Administration : toutes les associations, filtres optionnels status / verification. */
  @Roles(user_role.admin)
  @Get()
  async findAll(@Query() query: AdminClubQueryDto) {
    return this.clubService.findAll(query);
  }

  /** Associations dont je suis propriétaire ou gestionnaire. */
  @Roles(...ANY_MEMBER)
  @Get('mine')
  async findMine(@Req() req: AuthenticatedRequest) {
    return this.clubService.findMine(req.user.userId);
  }

  /** Compatibilité : équivalent de GET /club/mine (un admin peut consulter un autre utilisateur). */
  @Roles(...ANY_MEMBER)
  @Get('list/:id')
  async findAllByOwner(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const { role, userId } = req.user;
    if (role !== user_role.admin && userId !== id) {
      throw new ForbiddenException(
        "Vous n'êtes pas autorisé à voir cette liste",
      );
    }
    return this.clubService.findAllByOwner(id);
  }

  // ── Invitations reçues ──
  @Roles(...ANY_MEMBER)
  @Get('invitations/me')
  async myInvitations(@Req() req: AuthenticatedRequest) {
    return this.membership.myInvitations(req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post('invitations/:invitationId/accept')
  @HttpCode(200)
  async acceptInvitation(
    @Param('invitationId', ParseIntPipe) invitationId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.acceptInvitation(invitationId, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post('invitations/:invitationId/decline')
  @HttpCode(200)
  async declineInvitation(
    @Param('invitationId', ParseIntPipe) invitationId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.declineInvitation(invitationId, req.user);
  }

  // ── Transferts reçus ──
  @Roles(...ANY_MEMBER)
  @Get('transfers/me')
  async myTransfers(@Req() req: AuthenticatedRequest) {
    return this.membership.myTransfers(req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post('transfers/:transferId/accept')
  @HttpCode(200)
  async acceptTransfer(
    @Param('transferId', ParseIntPipe) transferId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.acceptTransfer(transferId, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post('transfers/:transferId/decline')
  @HttpCode(200)
  async declineTransfer(
    @Param('transferId', ParseIntPipe) transferId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.declineTransfer(transferId, req.user);
  }

  // ── Fiche association ──
  /** Public ; une association non active n'est visible que de ses membres et des admins. */
  @Public()
  @Get(':id')
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: OptionalAuthRequest,
  ) {
    return this.clubService.findPublic(id, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateClubDto: UpdateClubDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clubService.update(id, updateClubDto, req.user);
  }

  /** Compatibilité : archive l'association (comme POST /club/:id/archive). */
  @Roles(...ANY_MEMBER)
  @Delete(':id')
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clubService.remove(id, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post(':id/archive')
  @HttpCode(200)
  async archive(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clubService.archive(id, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post(':id/reactivate')
  @HttpCode(200)
  async reactivate(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.clubService.reactivate(id, req.user);
  }

  // ── Gestionnaires ──
  @Roles(...ANY_MEMBER)
  @Get(':id/managers')
  async getManagers(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.getManagers(id, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Delete(':id/managers/:userId')
  async removeManager(
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.removeManager(id, userId, req.user);
  }

  // ── Invitations envoyées (propriétaire) ──
  @Roles(...ANY_MEMBER)
  @Get(':id/invitations')
  async listInvitations(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.listInvitations(id, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Post(':id/invitations')
  async createInvitation(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: InviteManagerDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.createInvitation(id, dto.mail, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Delete(':id/invitations/:invitationId')
  async revokeInvitation(
    @Param('id', ParseIntPipe) id: number,
    @Param('invitationId', ParseIntPipe) invitationId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.revokeInvitation(id, invitationId, req.user);
  }

  // ── Transfert de propriété (propriétaire) ──
  @Roles(...ANY_MEMBER)
  @Post(':id/transfer')
  async requestTransfer(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: TransferOwnershipDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.requestTransfer(id, dto.toUserId, req.user);
  }

  @Roles(...ANY_MEMBER)
  @Delete(':id/transfer')
  async cancelTransfer(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.membership.cancelTransfer(id, req.user);
  }

  // ── Administration ──
  @Roles(user_role.admin)
  @Patch(':id/verification')
  async setVerification(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetClubVerificationDto,
  ) {
    return this.clubService.setVerification(id, dto.verified);
  }

  @Roles(user_role.admin)
  @Post(':id/suspend')
  @HttpCode(200)
  async suspend(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SuspendClubDto,
  ) {
    return this.clubService.suspend(id, dto.reason);
  }

  @Roles(user_role.admin)
  @Post(':id/unsuspend')
  @HttpCode(200)
  async unsuspend(@Param('id', ParseIntPipe) id: number) {
    return this.clubService.unsuspend(id);
  }
}
