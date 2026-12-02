import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { organization_status } from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { submitState } from './review-rules';
import type { ReviewListQueryDto } from './dto/review.dto';

import {
  REVIEW_SELECT,
  RESPONSE_SELECT,
  authorView,
  monthOf,
  presentContent,
  presentResponse,
  recipientView,
} from './review-presentation';
import { reviewSummaries } from './review-summaries';
import { ReviewService } from './review.service';

const PAGE_MAX = 50;
/** « Évaluations à faire » : événements dont l'échéance est passée depuis 60 jours au plus */
const ORGANIZER_HISTORY_DAYS = 60;

/**
 * Listes d'évaluations (lots 6c-6e) : « à faire » de l'organisateur, page d'évaluation d'un
 * événement, évaluations du bénévole, avis publics d'une association, avis d'un bénévole pour
 * l'équipe d'un événement. Lecture seule ; dépôt, modification et révélation : ReviewService.
 */
@Injectable()
export class ReviewQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly reviews: ReviewService,
  ) {}

  /**
   * « Évaluations à faire » de l'organisateur (lot 6d.3) : événements de ses associations avec
   * des bénévoles éligibles, état par événement — à faire (au moins une évaluation possible),
   * terminé (toutes déposées), expiré (délai écoulé, évaluations manquantes). Les événements
   * dont le délai est passé depuis plus de `ORGANIZER_HISTORY_DAYS` jours ne sont plus listés.
   * Compteurs seuls : jamais l'avis du bénévole sur l'association.
   */
  async organizerToDo(user: AuthUser, now = new Date()) {
    const since = new Date(now.getTime() - ORGANIZER_HISTORY_DAYS * 86_400_000);
    const windows = await this.prisma.review_window.findMany({
      where: {
        // Lot 7f : événements des associations gérées ET événements délégués (co-organisateur
        // actif, principal délégué), sans droit sur le reste de l'association
        OR: [
          {
            organization: ResourceAccessService.managedOrganizationsWhere(
              user.userId,
            ),
          },
          { event: ResourceAccessService.delegatedEventsWhere(user.userId) },
        ],
        eligible: true,
        deadline_at: { gt: since },
        volunteer_id: { not: null },
        NOT: { volunteer_id: user.userId },
      },
      select: {
        event_id: true,
        deadline_at: true,
        revealed_at: true,
        reviews: {
          where: { direction: 'volunteer_review' },
          select: { id: true },
        },
        event: {
          select: {
            name: true,
            end: true,
            organization: { select: { id: true, name: true } },
            media_association: { select: { url: true }, take: 1 },
          },
        },
      },
    });
    type Row = {
      eventId: number;
      eventName: string | null;
      eventImage: string | null;
      organizationId: number | null;
      organizationName: string | null;
      eventEnd: string | null;
      /** Échéance la plus proche d'une évaluation encore possible, sinon la dernière échéance */
      deadlineAt: Date;
      totalAssigned: number;
      feedbackDone: number;
      /** Évaluations encore possibles (délai non écoulé) */
      feedbackMissing: number;
      /** Évaluations non déposées dans le délai */
      feedbackExpired: number;
      /** Évaluations déposées, pas encore révélées (publication différée) */
      awaitingReveal: number;
      state: 'to_do' | 'done' | 'expired';
    };
    const byEvent = new Map<number, Row>();
    for (const w of windows) {
      const row: Row = byEvent.get(w.event_id) ?? {
        eventId: w.event_id,
        eventName: w.event.name,
        eventImage: w.event.media_association[0]?.url ?? null,
        organizationId: w.event.organization?.id ?? null,
        organizationName: w.event.organization?.name ?? null,
        eventEnd: w.event.end?.toISOString() ?? null,
        deadlineAt: w.deadline_at,
        totalAssigned: 0,
        feedbackDone: 0,
        feedbackMissing: 0,
        feedbackExpired: 0,
        awaitingReveal: 0,
        state: 'done',
      };
      const open = w.deadline_at > now;
      row.totalAssigned++;
      if (w.reviews.length) {
        row.feedbackDone++;
        if (!w.revealed_at) row.awaitingReveal++;
      } else if (open) {
        // Première évaluation possible : l'échéance affichée devient la plus proche ouverte
        if (row.feedbackMissing === 0 || w.deadline_at < row.deadlineAt)
          row.deadlineAt = w.deadline_at;
        row.feedbackMissing++;
      } else row.feedbackExpired++;
      if (row.feedbackMissing === 0 && w.deadline_at > row.deadlineAt)
        row.deadlineAt = w.deadline_at;
      byEvent.set(w.event_id, row);
    }
    const rank = { to_do: 0, expired: 1, done: 2 } as const;
    return [...byEvent.values()]
      .map((r) => ({
        ...r,
        state: (r.feedbackMissing > 0
          ? 'to_do'
          : r.feedbackExpired > 0
            ? 'expired'
            : 'done') satisfies Row['state'],
      }))
      .sort(
        (a, b) =>
          rank[a.state] - rank[b.state] ||
          (a.state === 'to_do'
            ? a.deadlineAt.getTime() - b.deadlineAt.getTime()
            : b.deadlineAt.getTime() - a.deadlineAt.getTime()),
      );
  }

  /** Page d'évaluation d'un événement (équipe) : un bénévole par fenêtre, avis de l'association. */
  async eventVolunteers(eventId: number, user: AuthUser, now = new Date()) {
    const event = await this.reviews.assertTeamOfEvent(eventId, user);
    const windows = await this.prisma.review_window.findMany({
      where: { event_id: eventId, volunteer_id: { not: null } },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        volunteer_id: true,
        opened_at: true,
        deadline_at: true,
        eligible: true,
        revealed_at: true,
        reviews: {
          where: { direction: 'volunteer_review' },
          select: {
            ...REVIEW_SELECT,
            window: { select: { deadline_at: true } },
            response: { select: RESPONSE_SELECT },
          },
        },
      },
    });
    const ids = windows.map((w) => w.volunteer_id!);
    const [profiles, assignments] = await Promise.all([
      this.prisma.profil.findMany({
        where: { user_id: { in: ids } },
        select: {
          user_id: true,
          first_name: true,
          last_name: true,
          profil_picture: true,
        },
      }),
      this.prisma.task_assign.findMany({
        where: {
          user_id: { in: ids },
          task: { event_id: eventId },
          status: { not: 'cancelled' },
        },
        select: {
          user_id: true,
          task: { select: { id: true, name: true } },
          slot: { select: { id: true, start: true, end: true } },
        },
        orderBy: { id: 'asc' },
      }),
    ]);
    const profileOf = new Map(profiles.map((p) => [p.user_id, p]));
    return {
      event: {
        id: event.id,
        name: event.name,
        end: event.end?.toISOString() ?? null,
      },
      volunteers: windows.map((w) => {
        const p = profileOf.get(w.volunteer_id!);
        const review = w.reviews[0] ?? null;
        const open = w.eligible && w.deadline_at > now;
        return {
          id: w.volunteer_id!,
          first_name: p?.first_name ?? '',
          last_name: p?.last_name ?? '',
          profil_picture: p?.profil_picture ?? null,
          tasks: [
            ...new Set(
              assignments
                .filter((a) => a.user_id === w.volunteer_id)
                .map((a) => a.task.name),
            ),
          ],
          /** Missions et créneaux (non annulés) du bénévole : filtres de la vue d'évaluation */
          missions: assignments
            .filter((a) => a.user_id === w.volunteer_id)
            .map((a) => ({
              taskId: a.task.id,
              taskName: a.task.name,
              slotId: a.slot?.id ?? null,
              start: a.slot?.start.toISOString() ?? null,
              end: a.slot?.end.toISOString() ?? null,
            })),
          window: {
            id: w.id,
            openedAt: w.opened_at,
            deadlineAt: w.deadline_at,
            eligible: w.eligible,
            revealedAt: w.revealed_at,
          },
          review: review ? authorView(review) : null,
          /** Le compte connecté est ce bénévole : aucune auto-évaluation */
          isSelf: w.volunteer_id === user.userId,
          canSubmit: open && !review && w.volunteer_id !== user.userId,
          canEdit: open && review?.status === 'pending',
          /** État explicite du dépôt par l'équipe (lot 6e) */
          state: submitState({
            eligible: w.eligible,
            deadlineAt: w.deadline_at,
            now,
            ownStatus: review?.status ?? null,
            blocked: w.volunteer_id === user.userId ? 'self' : null,
          }),
        };
      }),
    };
  }

  /**
   * Évaluations du bénévole connecté : par participation, son avis sur l'association (tout
   * état) et l'avis reçu (publié seulement ; masqué = état seul) ; agrégat de sa réputation.
   */
  async mine(user: AuthUser, query: ReviewListQueryDto, now = new Date()) {
    const take = Math.min(query.limit ?? 20, PAGE_MAX);
    const rows = await this.prisma.review_window.findMany({
      where: {
        volunteer_id: user.userId,
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: {
        id: true,
        organization_id: true,
        deadline_at: true,
        eligible: true,
        event: { select: { id: true, name: true, end: true } },
        organization: { select: { id: true, name: true } },
        reviews: {
          select: {
            ...REVIEW_SELECT,
            window: { select: { deadline_at: true } },
            response: { select: RESPONSE_SELECT },
          },
        },
      },
    });
    const managed = new Set(
      (
        await this.prisma.organization.findMany({
          where: {
            id: { in: rows.map((r) => r.organization_id) },
            ...ResourceAccessService.managedOrganizationsWhere(user.userId),
          },
          select: { id: true },
        })
      ).map((o) => o.id),
    );
    const items = rows.slice(0, take).map((w) => {
      const given = w.reviews.find(
        (r) => r.direction === 'organization_review',
      );
      const received = w.reviews.find(
        (r) => r.direction === 'volunteer_review',
      );
      const open = w.eligible && w.deadline_at > now;
      return {
        windowId: w.id,
        event: { id: w.event.id, name: w.event.name, end: w.event.end },
        organization: w.organization,
        deadlineAt: w.deadline_at,
        eligible: w.eligible,
        given: given ? authorView(given) : null,
        received: received ? recipientView(received) : null,
        canSubmit: open && !given && !managed.has(w.organization_id),
        canEdit: open && given?.status === 'pending',
        /** État explicite du dépôt (lot 6e) : jamais d'information sur l'avis reçu */
        state: submitState({
          eligible: w.eligible,
          deadlineAt: w.deadline_at,
          now,
          ownStatus: given?.status ?? null,
          blocked: managed.has(w.organization_id) ? 'own_organization' : null,
        }),
      };
    });
    const [summary, toDoCount] = await Promise.all([
      reviewSummaries(this.prisma, 'volunteer_review', [user.userId]).then(
        (m) => m.get(user.userId)!,
      ),
      this.volunteerToDoCount(user.userId, now),
    ]);
    return {
      summary,
      /** Évaluations encore à déposer, toutes pages confondues (lot 6e) */
      toDoCount,
      items,
      nextCursor: rows.length > take ? items[items.length - 1].windowId : null,
    };
  }

  /**
   * Nombre global des évaluations d'association que le bénévole peut encore déposer : fenêtre
   * éligible, non échue, sans avis déposé, association qu'il ne gère pas. Une requête, aucune
   * pagination (même règle que `canSubmit`).
   */
  volunteerToDoCount(userId: number, now = new Date()) {
    return this.prisma.review_window.count({
      where: {
        volunteer_id: userId,
        eligible: true,
        deadline_at: { gt: now },
        reviews: { none: { direction: 'organization_review' } },
        NOT: {
          organization: ResourceAccessService.managedOrganizationsWhere(userId),
        },
      },
    });
  }

  /**
   * Avis publiés sur une association (fiche publique) : agrégat, notes, commentaire, réponse ;
   * jamais l'auteur, l'événement ni la date exacte. Visibilité de la fiche (active, ou membre /
   * admin). L'équipe voit en plus ses possibilités de réponse.
   */
  async organizationReviews(
    organizationId: number,
    user: AuthUser | undefined,
    query: ReviewListQueryDto,
  ) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: ResourceAccessService.organizationAccessSelect(user),
    });
    if (
      !organization ||
      (organization.status !== organization_status.active &&
        !this.resourceAccess.canManage(organization, user))
    )
      throw new NotFoundException('Association introuvable');
    const member = this.resourceAccess.isOrganizationManager(
      organization,
      user,
    );
    const take = Math.min(query.limit ?? 20, PAGE_MAX);
    const rows = await this.prisma.review.findMany({
      where: {
        direction: 'organization_review',
        organization_id: organizationId,
        status: 'published',
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: { ...REVIEW_SELECT, response: { select: RESPONSE_SELECT } },
    });
    const summary = (
      await reviewSummaries(this.prisma, 'organization_review', [
        organizationId,
      ])
    ).get(organizationId)!;
    const items = rows.slice(0, take).map((r) => ({
      id: r.id,
      ...presentContent(r),
      publishedMonth: monthOf(r.published_at),
      response: presentResponse(r.response, member),
      ...(member ? { canRespond: !r.response?.hidden_at } : {}),
    }));
    return {
      organizationId,
      summary,
      items,
      nextCursor: rows.length > take ? items[items.length - 1].id : null,
    };
  }

  /**
   * Évaluations publiées d'un bénévole, pour l'équipe d'un événement où il est candidat ou
   * affecté (contexte de candidature ou de mission) : jamais publiques, sans auteur.
   */
  async volunteerReviewsForEvent(
    eventId: number,
    volunteerId: number,
    user: AuthUser,
    query: ReviewListQueryDto,
  ) {
    await this.resourceAccess.assertCanManageEvent(
      eventId,
      user,
      'applications',
    );
    const [application, assignment, account] = await Promise.all([
      this.prisma.user_apply_task.findFirst({
        where: { user_id: volunteerId, task: { event_id: eventId } },
        select: { user_id: true },
      }),
      this.prisma.task_assign.findFirst({
        where: { user_id: volunteerId, task: { event_id: eventId } },
        select: { id: true },
      }),
      this.prisma.user.findUnique({
        where: { id: volunteerId },
        select: { deleted_at: true },
      }),
    ]);
    if ((!application && !assignment) || !account || account.deleted_at)
      throw new NotFoundException('Bénévole introuvable pour cet événement');
    const take = Math.min(query.limit ?? 20, PAGE_MAX);
    const rows = await this.prisma.review.findMany({
      where: {
        direction: 'volunteer_review',
        volunteer_id: volunteerId,
        status: 'published',
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: {
        ...REVIEW_SELECT,
        response: { select: RESPONSE_SELECT },
        window: {
          select: { organization: { select: { id: true, name: true } } },
        },
      },
    });
    const summary = (
      await reviewSummaries(this.prisma, 'volunteer_review', [volunteerId])
    ).get(volunteerId)!;
    const items = rows.slice(0, take).map((r) => ({
      id: r.id,
      ...presentContent(r),
      organization: r.window.organization,
      publishedMonth: monthOf(r.published_at),
      response: presentResponse(r.response, false),
    }));
    return {
      volunteerId,
      summary,
      items,
      nextCursor: rows.length > take ? items[items.length - 1].id : null,
    };
  }
}
