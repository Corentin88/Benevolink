import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { ChatMessageService } from './chat-message.service';
import { ChatModerationService } from './chat-moderation.service';
import { ChatReportService } from './chat-report.service';
import { ChatReportAdminService } from './chat-report-admin.service';
import {
  AdminDecisionDto,
  AdminReportsQueryDto,
  CreateReportDto,
  ExclusionDto,
  ModerationCursorDto,
  ReasonDto,
  TeamDecisionDto,
  TeamReportsQueryDto,
  WarningDto,
} from './dto/moderation.dto';

/**
 * Modération événementielle (7h) et signalements (7i). Droits recalculés à chaque requête par
 * les services (équipe du salon, principal, déclarant, administration) ; masquer un bouton côté
 * client n'autorise jamais rien.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ChatModerationController {
  constructor(
    private readonly moderation: ChatModerationService,
    private readonly reports: ChatReportService,
    private readonly messages: ChatMessageService,
  ) {}

  // ── 7h : équipe ──

  @Post('chat/messages/:id/remove')
  @HttpCode(200)
  async removeMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReasonDto,
  ) {
    await this.moderation.removeMessage(id, req.user, dto.reason);
    return this.messages.view(id, req.user);
  }

  @Post('chat/attachments/:id/remove')
  @HttpCode(200)
  removeAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReasonDto,
  ) {
    return this.moderation.removeAttachment(id, req.user, dto.reason);
  }

  @Post('chat/rooms/:roomId/warnings')
  warn(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() dto: WarningDto,
  ) {
    return this.moderation.warn(roomId, req.user, dto);
  }

  @Get('chat/rooms/:roomId/moderation')
  log(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() q: ModerationCursorDto,
  ) {
    return this.moderation.log(roomId, req.user, q.cursor, q.limit);
  }

  @Post('event/:eventId/exclusions')
  exclude(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() dto: ExclusionDto,
  ) {
    return this.moderation.exclude(eventId, req.user, dto);
  }

  @Get('event/:eventId/exclusions')
  exclusions(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.moderation.exclusions(eventId, req.user);
  }

  // ── Personne concernée, déclarant ──

  @Get('chat/moderation/mine')
  mine(@Req() req: AuthenticatedRequest, @Query() q: ModerationCursorDto) {
    return this.moderation.mine(req.user, q.cursor, q.limit);
  }

  @Post('chat/reports')
  report(@Req() req: AuthenticatedRequest, @Body() dto: CreateReportDto) {
    return this.reports.create(req.user, dto);
  }

  @Get('chat/reports/mine')
  myReports(@Req() req: AuthenticatedRequest, @Query() q: ModerationCursorDto) {
    return this.reports.mine(req.user, q.cursor, q.limit);
  }

  @Post('chat/reports/:id/escalate')
  @HttpCode(200)
  escalate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reports.escalate(id, req.user);
  }

  // ── 7i : équipe ──

  @Get('chat/rooms/:roomId/reports')
  teamReports(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() q: TeamReportsQueryDto,
  ) {
    return this.reports.teamList(roomId, req.user, q.status, q.cursor, q.limit);
  }

  @Post('chat/reports/:id/decision')
  @HttpCode(200)
  teamDecide(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: TeamDecisionDto,
  ) {
    return this.reports.teamDecide(id, req.user, dto);
  }
}

/** Administration : dossiers de signalement du chat, suspension de compte. */
@Controller('admin')
@Roles(user_role.admin)
export class ChatAdminController {
  constructor(private readonly reports: ChatReportAdminService) {}

  @Get('chat-reports/summary')
  summary() {
    return this.reports.adminSummary();
  }

  @Get('chat-reports')
  list(@Query() q: AdminReportsQueryDto) {
    return this.reports.adminList(q.status, q.page, q.pageSize);
  }

  @Get('chat-reports/:id')
  detail(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reports.adminDetail(id, req.user);
  }

  @Get('chat-reports/:id/evidence/:evidenceId/content')
  async evidence(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('evidenceId', ParseIntPipe) evidenceId: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.reports.evidenceContent(id, evidenceId, req.user);
    res.set({
      'Content-Type': file.mime,
      ...(file.size !== undefined
        ? { 'Content-Length': String(file.size) }
        : {}),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    });
    return new StreamableFile(file.stream);
  }

  @Post('chat-reports/:id/decision')
  @HttpCode(200)
  decide(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AdminDecisionDto,
  ) {
    return this.reports.adminDecide(id, req.user, dto);
  }

  @Get('accounts/:userId/suspension')
  suspension(@Param('userId', ParseIntPipe) userId: number) {
    return this.reports.suspension(userId);
  }

  @Post('accounts/:userId/suspension/lift')
  @HttpCode(200)
  lift(
    @Req() req: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: ReasonDto,
  ) {
    return this.reports.liftSuspension(userId, req.user, dto.reason);
  }
}
