import { Controller, Get, Post, Body, Param, Req, ParseIntPipe } from '@nestjs/common';
import { FeedbackOrganizationService } from './feedback_organization.service';
import { CreateFeedbackOrganizationDto } from './dto/create-feedback_organization.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';

@Roles(user_role.organisator, user_role.admin)
@Controller('feedback')
export class FeedbackOrganizationController {

    constructor(private readonly feedbackService: FeedbackOrganizationService) { }

    // GET /feedback/notifications - Récupère les notifications de feedback pour l'organisateur
    @Get('notifications')
    getNotifications(@Req() req) {
        const organizatorId = req.user.userId;
        return this.feedbackService.getNotifications(organizatorId);
    }

    // POST /feedback/:eventId - Crée plusieurs feedbacks pour un événement
    @Post(':eventId')
    createMany(
        @Body() feedbacks: CreateFeedbackOrganizationDto[],
    ) {
        return this.feedbackService.createMany(feedbacks);
    }

    // GET /feedback/:eventId - Récupère les feedbacks pour un événement
    @Get(':eventId')
    getFeedbacks(
        @Param('eventId', ParseIntPipe) eventId: number,
        @Req() req,
    ) {
        const organizatorId = req.user.userId;
        return this.feedbackService.getFeedbackPageData(eventId, organizatorId);
    }


}