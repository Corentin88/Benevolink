import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
} from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { ScheduleService } from './schedule.service';
import { ReconfirmationService } from './reconfirmation.service';
import {
  CancelSlotDto,
  RefuseReconfirmationDto,
  RescheduleEventDto,
  RescheduleSlotDto,
} from './dto/schedule.dto';

/**
 * Reports, reconfirmations et historique (jalon 3c). Droits vérifiés dans les services :
 * équipe de l'association pour l'organisateur, propriétaire de la demande pour le bénévole.
 * `dryRun: true` renvoie les conséquences sans rien enregistrer.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ScheduleController {
  constructor(
    private readonly schedule: ScheduleService,
    private readonly reconfirmations: ReconfirmationService,
  ) {}

  // ------------------------------ Organisateur ------------------------------

  @Post('event/:id/reschedule')
  @HttpCode(200)
  rescheduleEvent(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RescheduleEventDto,
  ) {
    return this.schedule.rescheduleEvent(id, dto, req.user);
  }

  @Post('task-slot/:id/reschedule')
  @HttpCode(200)
  rescheduleSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RescheduleSlotDto,
  ) {
    return this.schedule.rescheduleSlot(id, dto, req.user);
  }

  @Post('task-slot/:id/cancel')
  @HttpCode(200)
  cancelSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CancelSlotDto,
  ) {
    return this.schedule.cancelSlot(id, dto, req.user);
  }

  @Get('event/:id/reconfirmations')
  eventReconfirmations(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.schedule.eventReconfirmations(id, req.user);
  }

  @Get('event/:id/history')
  eventHistory(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.schedule.eventHistory(id, req.user);
  }

  // ------------------------------ Bénévole ------------------------------

  @Get('reconfirmations/mine')
  mine(@Req() req: AuthenticatedRequest) {
    return this.reconfirmations.mine(req.user);
  }

  @Post('reconfirmations/:id/accept')
  @HttpCode(200)
  accept(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reconfirmations.accept(id, req.user);
  }

  @Post('reconfirmations/:id/refuse')
  @HttpCode(200)
  refuse(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RefuseReconfirmationDto,
  ) {
    return this.reconfirmations.refuse(id, dto.note, req.user);
  }
}
