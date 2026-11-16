import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Req,
  ParseIntPipe,
  ParseArrayPipe,
} from '@nestjs/common';
import { FeedbackOrganizationService } from './feedback_organization.service';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { CreateFeedbackOrganizationDto } from './dto/create-feedback_organization.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

// Tout compte connecté : chaque action est limitée aux événements des associations gérées
@Roles(user_role.volunteer, user_role.admin)
@Controller('feedback')
export class FeedbackOrganizationController {
  constructor(private readonly feedbackService: FeedbackOrganizationService) {}

  // GET /feedback/notifications - Récupère les notifications de feedback pour l'organisateur
  @Get('notifications')
  getNotifications(@Req() req: AuthenticatedRequest) {
    const organizatorId = req.user.userId;
    return this.feedbackService.getNotifications(organizatorId);
  }

  // POST /feedback/:eventId - Crée plusieurs feedbacks pour un événement
  @Post(':eventId')
  createMany(
    @Param('eventId', ParseIntPipe) eventId: number,
    // Le ValidationPipe global ne valide pas les éléments d'un tableau : ParseArrayPipe le fait
    @Body(
      new ParseArrayPipe({
        items: CreateFeedbackOrganizationDto,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    feedbacks: CreateFeedbackOrganizationDto[],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.feedbackService.createMany(eventId, feedbacks, req.user);
  }

  // GET /feedback/:eventId - Récupère les feedbacks pour un événement
  @Get(':eventId')
  getFeedbacks(
    @Param('eventId', ParseIntPipe) eventId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.feedbackService.getFeedbackPageData(eventId, req.user);
  }
}
