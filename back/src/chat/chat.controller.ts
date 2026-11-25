import {
  Body,
  Controller,
  ConflictException,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  ChatAttachmentService,
  type UploadedChatFile,
} from './chat-attachment.service';
import { chatQuotas } from './chat-attachment-rules';
import {
  AttachmentListQueryDto,
  DownloadQueryDto,
  AnnouncementDto,
  ChatPreferencesDto,
  CursorQueryDto,
  EditMessageDto,
  FeaturedBadgesDto,
  MarkReadDto,
  MessagesQueryDto,
  MuteDto,
  ParticipantsQueryDto,
  ReactionDto,
  RoomListQueryDto,
  SearchQueryDto,
  SendMessageDto,
} from './dto/chat.dto';
import { ChatMessageService } from './chat-message.service';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import {
  DesignateCoOrganizerDto,
  RemoveCoOrganizerDto,
} from './dto/co-organizer.dto';
import { ChatService } from './chat.service';
import { previewToken } from './chat-preview';
import { PreviewQueryDto } from './dto/moderation.dto';
import { Public } from 'src/utils/decorators/public-decorators';
import { corsOrigins } from 'src/utils/cors-origins';
import { publicPrefix } from 'src/utils/public-prefix';
import { PrincipalTransferService } from './principal-transfer.service';

/**
 * Chat événementiel — socle (lot 7a). Chaque route recalcule les droits réels du compte
 * (`ChatAccessService`) ; un salon sans rôle renvoie 404, l'admin n'a aucun accès libre.
 */
/** Borne multipart absolue : plus grand fichier admis (équipe), configurable côté serveur */
const UPLOAD_HARD_LIMIT = Math.max(
  chatQuotas().team.fileMax,
  chatQuotas().volunteer.fileMax,
);

@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly transfers: PrincipalTransferService,
    private readonly messagesService: ChatMessageService,
    private readonly attachments: ChatAttachmentService,
  ) {}

  @Get('chat/rooms')
  rooms(@Req() req: AuthenticatedRequest, @Query() query: RoomListQueryDto) {
    return this.chat.listRooms(req.user, query);
  }

  @Get('chat/unread-count')
  unreadCount(@Req() req: AuthenticatedRequest) {
    return this.chat.unreadTotal(req.user);
  }

  @Get('chat/preferences')
  preferences(@Req() req: AuthenticatedRequest) {
    return this.chat.preferences(req.user);
  }

  @Patch('chat/preferences')
  updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() body: ChatPreferencesDto,
  ) {
    return this.chat.updatePreferences(req.user, body);
  }

  @Get('chat/featured-badges')
  featuredBadges(@Req() req: AuthenticatedRequest) {
    return this.chat.featuredBadges(req.user);
  }

  @Put('chat/featured-badges')
  setFeaturedBadges(
    @Req() req: AuthenticatedRequest,
    @Body() body: FeaturedBadgesDto,
  ) {
    return this.chat.setFeaturedBadges(req.user, body.codes);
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
    @Query() query: ParticipantsQueryDto,
  ) {
    return this.chat.participants(roomId, req.user, query.taskId);
  }

  @Get('chat/rooms/:roomId/participants/:userId')
  participant(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Param('userId', ParseIntPipe) userId: number,
  ) {
    return this.chat.participant(roomId, userId, req.user);
  }

  // ── Pièces jointes (7g) ──

  /** Téléversement (multipart, champ `file`), un fichier par requête ; quarantaine jusqu'à l'analyse. */
  @Post('chat/rooms/:roomId/attachments')
  @UseInterceptors(
    FileInterceptor('file', {
      // Borne haute absolue (équipe) ; bornes par rôle contrôlées par le service
      limits: { fileSize: UPLOAD_HARD_LIMIT, files: 1, fields: 2, parts: 3 },
    }),
  )
  upload(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @UploadedFile() file: UploadedChatFile | undefined,
  ) {
    return this.attachments.upload(roomId, req.user, file);
  }

  @Get('chat/rooms/:roomId/attachments')
  listAttachments(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() query: AttachmentListQueryDto,
  ) {
    return this.attachments.list(roomId, req.user, query);
  }

  @Get('chat/rooms/:roomId/attachments/quota')
  attachmentQuota(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
  ) {
    return this.attachments.quota(roomId, req.user);
  }

  @Get('chat/attachments/:id')
  attachment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.attachments.get(id, req.user);
  }

  /**
   * Octets privés (jeton exigé, droits revérifiés) : jamais d'URL publique, jamais mis en cache ;
   * affichage dans le navigateur réservé aux images et PDF, sous bac à sable sans script.
   */
  @Get('chat/attachments/:id/content')
  async content(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: DownloadQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.attachments.open(id, req.user);
    const inline = !!query.inline && file.inlineAllowed;
    res.set({
      'Content-Type': file.mime,
      'Content-Length': String(file.size),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-site',
    });
    return new StreamableFile(file.stream);
  }

  /** Lot 7j : URL d'aperçu courte durée sur l'origine de l'API (PDF et images disponibles). */
  @Post('chat/attachments/:id/preview')
  @HttpCode(200)
  async preview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const file = await this.attachments.open(id, req.user);
    file.stream.destroy();
    if (!file.inlineAllowed)
      throw new ConflictException({
        statusCode: 409,
        message: 'Aperçu indisponible pour ce format : téléchargez le fichier.',
        code: 'PREVIEW_UNAVAILABLE',
      });
    const { token, expiresAt } = previewToken(id, req.user.userId);
    // Derrière le proxy nginx du frontend : même origine que la page, préfixe `/api`
    const origin = `${req.protocol}://${req.get('host')}${publicPrefix(req.headers['x-forwarded-prefix'])}`;
    return {
      url: `${origin}/chat/attachments/${id}/preview?token=${encodeURIComponent(token)}`,
      expiresAt,
    };
  }

  /**
   * Aperçu servi dans une iframe du front : jeton signé (60 s, compte + fichier), droits du
   * salon REVÉRIFIÉS (compte supprimé, suspendu, exclu ou salon expiré = 404). Origine distincte
   * du front, contenu déjà contrôlé (PDF sans JavaScript, action ni fichier incorporé), aucun
   * script autorisé hors lecteur intégré du navigateur, intégration limitée au front.
   */
  @Public()
  @Get('chat/attachments/:id/preview')
  async previewContent(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: PreviewQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.attachments.openPreview(id, query.token);
    const ancestors =
      corsOrigins(process.env.FRONTEND_URL).join(' ') || "'none'";
    res.set({
      'Content-Type': file.mime,
      'Content-Length': String(file.size),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors ${ancestors}`,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    return new StreamableFile(file.stream);
  }

  @Delete('chat/attachments/:id')
  deleteAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.attachments.remove(id, req.user);
  }

  // ── Messages (7b), lecture (7d), annonces et épinglage (7e) ──

  @Get('chat/rooms/:roomId/messages')
  messages(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() query: MessagesQueryDto,
  ) {
    if (query.ids)
      return this.messagesService.byIds(roomId, req.user, query.ids);
    return this.messagesService.list(roomId, req.user, query);
  }

  @Get('chat/rooms/:roomId/search')
  search(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() query: SearchQueryDto,
  ) {
    return this.messagesService.search(roomId, req.user, query);
  }

  @Post('chat/rooms/:roomId/messages')
  send(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() body: SendMessageDto,
  ) {
    return this.messagesService.send(roomId, req.user, body);
  }

  @Post('chat/rooms/:roomId/announcements')
  announce(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() body: AnnouncementDto,
  ) {
    return this.messagesService.announce(roomId, req.user, body);
  }

  @Get('chat/rooms/:roomId/announcements')
  announcements(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() query: CursorQueryDto,
  ) {
    return this.messagesService.announcements(roomId, req.user, query);
  }

  @Get('chat/rooms/:roomId/pins')
  pins(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
  ) {
    return this.messagesService.pins(roomId, req.user);
  }

  @Post('chat/rooms/:roomId/read')
  read(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() body: MarkReadDto,
  ) {
    return this.messagesService.markRead(roomId, req.user, body.messageId);
  }

  @Post('chat/rooms/:roomId/read-all')
  readAll(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
  ) {
    return this.messagesService.markRead(roomId, req.user);
  }

  @Post('chat/rooms/:roomId/mute')
  mute(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() body: MuteDto,
  ) {
    return this.messagesService.setMuted(roomId, req.user, body.muted);
  }

  @Patch('chat/messages/:id')
  edit(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: EditMessageDto,
  ) {
    return this.messagesService.edit(id, req.user, body);
  }

  @Delete('chat/messages/:id')
  deleteMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.messagesService.remove(id, req.user);
  }

  @Post('chat/messages/:id/reactions')
  react(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ReactionDto,
  ) {
    return this.messagesService.react(id, req.user, body);
  }

  @Post('chat/messages/:id/pin')
  pin(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.messagesService.pin(id, req.user);
  }

  @Post('chat/messages/:id/unpin')
  unpin(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.messagesService.unpin(id, req.user);
  }

  @Post('chat/messages/:id/ack')
  ack(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.messagesService.ack(id, req.user);
  }

  @Get('chat/messages/:id/acks')
  acks(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.messagesService.acks(id, req.user);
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
