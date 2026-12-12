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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { user_role } from 'prisma/generated/prisma/enums';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { ApplicationService } from './application.service';
import { ApplicationQueryService } from './application-query.service';
import { WaitlistService } from './waitlist.service';
import {
  WithdrawalService,
  type UploadedJustification,
} from './withdrawal.service';
import { ATTACHMENT_MAX_BYTES } from './application-rules';
import {
  ApplyDto,
  DecideApplicationDto,
  OfferSeatDto,
  ReviewWithdrawalDto,
  WithdrawAssignmentDto,
} from './dto/application.dto';

/**
 * Candidatures, liste d'attente et désistements (lot 4a). Droits vérifiés dans le service :
 * propriétaire de la candidature / mission pour le bénévole, équipe de l'association pour
 * l'organisateur.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ApplicationController {
  constructor(
    private readonly applications: ApplicationService,
    private readonly waitlists: WaitlistService,
    private readonly withdrawals: WithdrawalService,
    private readonly queries: ApplicationQueryService,
  ) {}

  // ------------------------------ Bénévole ------------------------------

  @Post('task-slot/:id/apply')
  apply(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ApplyDto,
  ) {
    return this.applications.apply(id, dto, req.user);
  }

  @Get('applications/mine')
  mine(@Req() req: AuthenticatedRequest, @Query('eventId') eventId?: string) {
    const parsed = eventId ? Number.parseInt(eventId, 10) : undefined;
    return this.queries.mine(
      req.user,
      Number.isInteger(parsed) && parsed! > 0 ? parsed : undefined,
    );
  }

  @Post('applications/:id/withdraw')
  @HttpCode(200)
  withdrawApplication(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.applications.withdrawApplication(id, req.user);
  }

  @Post('assignments/:id/withdraw')
  @HttpCode(200)
  withdrawAssignment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: WithdrawAssignmentDto,
  ) {
    return this.withdrawals.withdrawAssignment(id, dto, req.user);
  }

  /** Justificatif (multipart, champ `file`) : PDF / PNG / JPEG, 2 Mo, gardé en mémoire puis en base. */
  @Post('withdrawals/:id/attachment')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1 },
    }),
  )
  addAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: UploadedJustification | undefined,
  ) {
    return this.withdrawals.addAttachment(id, file, req.user);
  }

  /** Téléchargement privé : jamais affiché dans le navigateur, jamais mis en cache. */
  @Get('withdrawals/:id/attachment')
  async getAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.withdrawals.getAttachment(id, req.user);
    res.set({
      'Content-Type': file.mimeType,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(file.data);
  }

  @Post('waitlist-offers/:id/accept')
  @HttpCode(200)
  acceptOffer(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.waitlists.acceptOffer(id, req.user);
  }

  @Post('waitlist-offers/:id/decline')
  @HttpCode(200)
  declineOffer(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.waitlists.declineOffer(id, req.user);
  }

  // ------------------------------ Équipe de l'association (lot 4b) ------------------------------

  @Get('event/:id/applications')
  eventApplications(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.queries.eventApplications(id, req.user);
  }

  @Get('event/:id/withdrawals')
  eventWithdrawals(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.queries.eventWithdrawals(id, req.user);
  }

  @Post('applications/:id/decision')
  @HttpCode(200)
  decide(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DecideApplicationDto,
  ) {
    return this.applications.decide(id, dto, req.user);
  }

  @Post('waitlist-offers/:id/cancel')
  @HttpCode(200)
  cancelOffer(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.waitlists.cancelOffer(id, req.user);
  }

  @Get('task-slot/:id/waitlist')
  waitlist(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.waitlists.waitlist(id, req.user);
  }

  @Post('task-slot/:id/waitlist/offer')
  offerSeat(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: OfferSeatDto,
  ) {
    return this.waitlists.offerSeat(id, dto, req.user);
  }

  @Post('withdrawals/:id/review')
  @HttpCode(200)
  reviewWithdrawal(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewWithdrawalDto,
  ) {
    return this.withdrawals.reviewWithdrawal(id, dto, req.user);
  }
}
