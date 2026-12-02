import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import type {
  AuthenticatedRequest,
  OptionalAuthRequest,
} from 'src/auth/authenticated-request';
import { Public } from 'src/utils/decorators/public-decorators';
import { Roles } from 'src/utils/decorators/roles.decorators';
import {
  ModerationDto,
  OrganizationModerationQueryDto,
  OrganizationReviewDto,
  ReportDecisionDto,
  ReportListQueryDto,
  ReviewListQueryDto,
  ReviewReportDto,
  ReviewResponseDto,
  UpdateReviewDto,
  VolunteerReviewDto,
} from './dto/review.dto';
import { ReviewModerationService } from './review-moderation.service';
import { ReviewService } from './review.service';
import { ReviewQueryService } from './review-query.service';

/**
 * Évaluations réciproques (lot 6c). Chaque route contrôle elle-même la partie (bénévole ou
 * équipe actuelle de l'association) ; un contenu non visible renvoie 404 (aucune fuite).
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ReviewController {
  constructor(
    private readonly reviews: ReviewService,
    private readonly queries: ReviewQueryService,
    private readonly moderation: ReviewModerationService,
  ) {}

  // ── Organisateur ──
  /** Remplace `GET /feedback/notifications` (page « Évaluations à faire »). */
  @Get('reviews/organizer/to-do')
  organizerToDo(@Req() req: AuthenticatedRequest) {
    return this.queries.organizerToDo(req.user);
  }

  @Get('event/:eventId/reviews/volunteers')
  eventVolunteers(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
  ) {
    return this.queries.eventVolunteers(eventId, req.user);
  }

  @Post('event/:eventId/reviews/volunteers/:userId')
  submitVolunteer(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: VolunteerReviewDto,
  ) {
    return this.reviews.submitVolunteerReview(eventId, userId, dto, req.user);
  }

  /** Évaluations publiées d'un candidat / affecté, pour l'équipe de l'événement. */
  @Get('event/:eventId/volunteers/:userId/reviews')
  volunteerReviews(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: ReviewListQueryDto,
  ) {
    return this.queries.volunteerReviewsForEvent(
      eventId,
      userId,
      req.user,
      query,
    );
  }

  // ── Bénévole ──
  @Post('event/:eventId/reviews/organization')
  submitOrganization(
    @Req() req: AuthenticatedRequest,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() dto: OrganizationReviewDto,
  ) {
    return this.reviews.submitOrganizationReview(eventId, dto, req.user);
  }

  @Get('reviews/mine')
  mine(@Req() req: AuthenticatedRequest, @Query() query: ReviewListQueryDto) {
    return this.queries.mine(req.user, query);
  }

  @Get('reviews/reports/mine')
  myReports(@Req() req: AuthenticatedRequest) {
    return this.moderation.myReports(req.user);
  }

  // ── Une évaluation (parties) ──
  @Get('reviews/:id')
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reviews.findOne(id, req.user);
  }

  @Patch('reviews/:id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateReviewDto,
  ) {
    return this.reviews.update(id, dto, req.user);
  }

  @Get('reviews/:id/moderation')
  decisions(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.moderation.decisionsAbout(id, req.user);
  }

  @Put('reviews/:id/response')
  respond(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewResponseDto,
  ) {
    return this.moderation.respond(id, dto, req.user);
  }

  @Post('reviews/:id/reports')
  reportReview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewReportDto,
  ) {
    return this.moderation.report({ reviewId: id }, dto, req.user);
  }

  @Post('review-responses/:id/reports')
  reportResponse(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewReportDto,
  ) {
    return this.moderation.report({ responseId: id }, dto, req.user);
  }

  /** Suivi de modération de l'association (équipe et admins). */
  @Get('club/:id/reviews/moderation')
  organizationModeration(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: OrganizationModerationQueryDto,
  ) {
    return this.moderation.organizationModeration(id, req.user, query);
  }

  // ── Fiche association (publique, visibilité de la fiche) ──
  @Public()
  @Get('club/:id/reviews')
  organizationReviews(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ReviewListQueryDto,
  ) {
    return this.queries.organizationReviews(id, req.user, query);
  }
}

/** Modération des évaluations : administrateurs uniquement. */
@Controller('admin')
@Roles(user_role.admin)
export class ReviewAdminController {
  constructor(private readonly moderation: ReviewModerationService) {}

  @Get('review-reports/summary')
  summary() {
    return this.moderation.openReportCounts();
  }

  @Get('review-reports')
  reports(@Query() query: ReportListQueryDto) {
    return this.moderation.listReports(query);
  }

  @Post('review-reports/:id/decision')
  decide(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReportDecisionDto,
  ) {
    return this.moderation.decideReport(id, dto, req.user);
  }

  @Get('reviews/:id')
  review(@Param('id', ParseIntPipe) id: number) {
    return this.moderation.adminReview(id);
  }

  @Post('reviews/:id/moderation')
  moderateReview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ModerationDto,
  ) {
    return this.moderation.moderate({ reviewId: id }, dto, req.user);
  }

  @Post('review-responses/:id/moderation')
  moderateResponse(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ModerationDto,
  ) {
    return this.moderation.moderate({ responseId: id }, dto, req.user);
  }
}
