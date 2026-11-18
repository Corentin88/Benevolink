import { Controller, Get, Param, ParseIntPipe, Req } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { BadgeService } from './badge.service';

/**
 * Consultation des badges (lot 6b), lecture seule : aucun calcul accepté depuis le client.
 * Bénévole : ses badges et sa progression ; association : badges visibles comme sa fiche,
 * progression pour son équipe ; badges d'un bénévole : équipe d'un événement où il a candidaté
 * ou été affecté, uniquement. Pas d'annuaire, pas de classement.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class BadgeController {
  constructor(private readonly badges: BadgeService) {}

  @Get('badges/catalog')
  catalog() {
    return this.badges.catalog();
  }

  @Get('badges/me')
  mine(@Req() req: AuthenticatedRequest) {
    return this.badges.mine(req.user);
  }

  @Get('club/:id/badges')
  organization(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.badges.organizationBadges(id, req.user);
  }

  @Get('event/:eventId/volunteers/:userId/badges')
  volunteer(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Param('userId', ParseIntPipe) userId: number,
  ) {
    return this.badges.volunteerInEvent(eventId, userId, req.user);
  }
}
