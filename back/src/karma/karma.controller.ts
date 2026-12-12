import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Req,
} from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { KarmaHistoryQueryDto } from './dto/karma-history.dto';
import { KarmaService } from './karma.service';

/**
 * Consultation du karma (lot 6a), lecture seule : aucun calcul accepté depuis le client.
 * Karma bénévole : titulaire seul. Karma associatif : visible comme la fiche de l'association ;
 * historique réservé à son équipe (propriétaire, gestionnaires) et aux admins.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class KarmaController {
  constructor(private readonly karma: KarmaService) {}

  @Get('karma/me')
  mine(@Req() req: AuthenticatedRequest) {
    return this.karma.mine(req.user);
  }

  @Get('karma/me/history')
  myHistory(
    @Req() req: AuthenticatedRequest,
    @Query() query: KarmaHistoryQueryDto,
  ) {
    return this.karma.myHistory(req.user, query);
  }

  @Get('club/:id/karma')
  organization(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.karma.organizationKarma(id, req.user);
  }

  @Get('club/:id/karma/history')
  organizationHistory(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: KarmaHistoryQueryDto,
  ) {
    return this.karma.organizationHistory(id, req.user, query);
  }
}
