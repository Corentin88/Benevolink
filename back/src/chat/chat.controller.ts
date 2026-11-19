import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
} from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import {
  DesignateCoOrganizerDto,
  RemoveCoOrganizerDto,
} from './dto/co-organizer.dto';
import { ChatService } from './chat.service';
import { PrincipalTransferService } from './principal-transfer.service';

/**
 * Chat événementiel — socle (lot 7a). Chaque route recalcule les droits réels du compte
 * (`ChatAccessService`) ; un salon sans rôle renvoie 404, l'admin n'a aucun accès libre.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly transfers: PrincipalTransferService,
  ) {}

  @Get('chat/rooms')
  rooms(@Req() req: AuthenticatedRequest) {
    return this.chat.listRooms(req.user);
  }

  @Get('chat/rooms/:roomId')
  room(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
  ) {
    return this.chat.room(roomId, req.user);
  }

  @Get('chat/rooms/:roomId/participants')
  participants(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
  ) {
    return this.chat.participants(roomId, req.user);
  }

  @Get('event/:eventId/chat')
  roomOfEvent(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.chat.roomOfEvent(eventId, req.user);
  }

  @Get('event/:eventId/co-organizers')
  coOrganizers(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.chat.coOrganizers(eventId, req.user);
  }

  @Post('event/:eventId/co-organizers')
  designate(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() body: DesignateCoOrganizerDto,
  ) {
    return this.chat.designate(eventId, body.userId, req.user);
  }

  @Post('event/:eventId/co-organizers/:userId/remove')
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: RemoveCoOrganizerDto,
  ) {
    return this.chat.remove(eventId, userId, body.reason, req.user);
  }

  // ── Transfert de la responsabilité principale ──

  @Get('event/:eventId/principal-transfers')
  transferHistory(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.transfers.history(eventId, req.user);
  }

  @Post('event/:eventId/principal-transfers')
  proposeTransfer(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() body: DesignateCoOrganizerDto,
  ) {
    return this.transfers.propose(eventId, body.userId, req.user);
  }

  @Get('principal-transfers/mine')
  myTransfers(@Req() req: AuthenticatedRequest) {
    return this.transfers.mine(req.user);
  }

  @Post('principal-transfers/:id/accept')
  acceptTransfer(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.transfers.accept(id, req.user);
  }

  @Post('principal-transfers/:id/decline')
  declineTransfer(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.transfers.decline(id, req.user);
  }

  @Post('principal-transfers/:id/cancel')
  cancelTransfer(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.transfers.cancel(id, req.user);
  }
}
