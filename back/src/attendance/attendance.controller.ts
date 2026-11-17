import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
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
import { ATTACHMENT_MAX_BYTES } from 'src/application/application-rules';
import type { UploadedJustification } from 'src/application/application.service';
import { AttendanceService } from './attendance.service';
import {
  CreateClaimDto,
  RecordAttendanceDto,
  ResolveClaimDto,
} from './dto/attendance.dto';

/**
 * Suivi des participations (lot 4c). Droits vérifiés dans le service : équipe de l'association
 * (ou admin) pour pointer et traiter les demandes, bénévole concerné pour ses demandes.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('event/:id/attendance')
  eventAttendance(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.attendance.eventAttendance(id, req.user);
  }

  @Post('assignments/:id/attendance')
  @HttpCode(200)
  record(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RecordAttendanceDto,
  ) {
    return this.attendance.record(id, dto, req.user);
  }

  @Get('attendance/mine')
  mine(@Req() req: AuthenticatedRequest) {
    return this.attendance.mine(req.user);
  }

  @Post('assignments/:id/attendance-claims')
  createClaim(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateClaimDto,
  ) {
    return this.attendance.createClaim(id, dto, req.user);
  }

  @Post('attendance-claims/:id/attachment')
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
    return this.attendance.addClaimAttachment(id, file, req.user);
  }

  /** Téléchargement privé : jamais affiché dans le navigateur, jamais mis en cache. */
  @Get('attendance-claims/:id/attachment')
  async getAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.attendance.getClaimAttachment(id, req.user);
    res.set({
      'Content-Type': file.mimeType,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(file.data);
  }

  @Post('attendance-claims/:id/resolve')
  @HttpCode(200)
  resolve(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolveClaimDto,
  ) {
    return this.attendance.resolveClaim(id, dto, req.user);
  }
}
