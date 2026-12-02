import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  review_direction,
  review_moderation_action,
  review_status,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { readCommitted } from 'src/utils/transactions';
import { conflict } from 'src/utils/http-errors';
import { displayName } from 'src/user/display-name';
import { eventTeam, notify, NotificationInput } from 'src/notification/notify';
import { deriveStatus, fromColumns } from './review-rules';
import {
  authorParty,
  Party,
  REVIEW_LINKS,
  ReviewService,
} from './review.service';
import type {
  ModerationDto,
  ReportDecisionDto,
  ReportListQueryDto,
  ReviewReportDto,
  ReviewResponseDto,
} from './dto/review.dto';

type Tx = Prisma.TransactionClient;

const PAGE_MAX = 50;
const NAME_SELECT = {
  id: true,
  deleted_at: true,
  profil: { select: { first_name: true, last_name: true }, take: 1 },
} satisfies Prisma.userSelect;

const WINDOW_SELECT = {
  id: true,
  event_id: true,
  organization_id: true,
  volunteer_id: true,
  eligible: true,
  event: { select: { name: true } },
} as const;

type WindowInfo = Prisma.review_windowGetPayload<{
  select: typeof WINDOW_SELECT;
}>;

const other = (p: Party): Party =>
  p === 'volunteer' ? 'organization' : 'volunteer';

/** Avis invisible pour son destinataire : ni révélé ni masqué (en attente ou invalidé). */
const concealedFrom = (
  party: Party,
  r: { direction: review_direction; status: review_status },
) =>
  party !== authorParty(r.direction) &&
  (r.status === 'pending' || r.status === 'invalidated');

/**
 * Lot 6c — droit de réponse, signalements / contestations et modération (BL-EVAL-02, 04).
 * Toutes les écritures sous le verrou de la fenêtre (comme le dépôt et la révélation).
 * Un signalement ne masque rien ; seul un admin masque ou rétablit, motif et auteur journalisés
 * (`review_moderation`, ajout seul). Aucune route ne permet de réécrire une note.
 */
@Injectable()
export class ReviewModerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reviews: ReviewService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  /** Comptes d'une partie à prévenir (équipe actuelle de l'association, ou le bénévole). */
  private async partyUsers(tx: Tx, w: WindowInfo, party: Party) {
    if (party === 'volunteer') return w.volunteer_id ? [w.volunteer_id] : [];
    return (await eventTeam(tx, w.event_id)).filter(
      (id) => id !== w.volunteer_id,
    );
  }

  private linkFor(w: WindowInfo, party: Party) {
    return party === 'volunteer'
      ? REVIEW_LINKS.volunteer
      : REVIEW_LINKS.organization(w.organization_id);
  }

  private async moderationNotice(
    tx: Tx,
    w: WindowInfo,
    party: Party,
    reviewId: number,
    dedupeKey: string,
    body: string,
  ): Promise<NotificationInput[]> {
    return (await this.partyUsers(tx, w, party)).map((userId) => ({
      userId,
      kind: 'review_moderation' as const,
      title: 'Décision de modération',
      body,
      link: this.linkFor(w, party),
      resourceType: 'review',
      resourceId: reviewId,
      eventId: w.event_id,
      dedupeKey,
    }));
  }

  /** Charge l'évaluation et verrouille sa fenêtre ; 404 si absente. */
  private async lockedReview(tx: Tx, reviewId: number) {
    const head = await tx.review.findUnique({
      where: { id: reviewId },
      select: { window_id: true },
    });
    if (!head) throw new NotFoundException('Évaluation introuvable');
    await this.reviews.lockWindow(tx, head.window_id);
    return tx.review.findUniqueOrThrow({
      where: { id: reviewId },
      select: {
        id: true,
        direction: true,
        status: true,
        published_at: true,
        hidden_at: true,
        window: { select: WINDOW_SELECT },
        response: {
          select: { id: true, version: true, hidden_at: true },
        },
      },
    });
  }

  // ── Droit de réponse ──────────────────────────────────────────────────────────────────────

  /**
   * Réponse du destinataire à une évaluation publiée : création, ou modification (version
   * attendue) journalisée. Une réponse masquée par la modération n'est plus modifiable.
   */
  async respond(reviewId: number, dto: ReviewResponseDto, user: AuthUser) {
    const now = new Date();
    return readCommitted(this.prisma, async (tx) => {
      const r = await this.lockedReview(tx, reviewId);
      const party = await this.reviews.partyOf(tx, r.window, user);
      if (party === null) throw new NotFoundException('Évaluation introuvable');
      // Destinataire : un avis non révélé ou invalidé n'existe pas pour lui (comme findOne)
      if (concealedFrom(party, r))
        throw new NotFoundException('Évaluation introuvable');
      if (party === authorParty(r.direction))
        throw new ForbiddenException(
          'Seul le destinataire de l’évaluation peut y répondre.',
        );
      if (r.status !== 'published')
        throw conflict(
          'Cette évaluation n’est pas publiée : aucune réponse possible.',
          'REVIEW_NOT_PUBLISHED',
        );
      let responseId: number;
      if (r.response) {
        if (r.response.hidden_at)
          throw conflict(
            'Cette réponse a été masquée par la modération.',
            'RESPONSE_HIDDEN',
          );
        if (dto.version !== r.response.version)
          throw conflict(
            'Cette réponse a été modifiée entre-temps. Rechargez-la.',
            'STALE_RESPONSE',
          );
        responseId = r.response.id;
        await tx.review_response.update({
          where: { id: responseId },
          data: {
            body: dto.body,
            author_id: user.userId,
            version: { increment: 1 },
            updated_at: now,
            revisions: {
              create: {
                author_id: user.userId,
                body: dto.body,
                created_at: now,
              },
            },
          },
        });
      } else {
        const created = await tx.review_response.create({
          data: {
            review_id: r.id,
            author_id: user.userId,
            body: dto.body,
            created_at: now,
            updated_at: now,
            revisions: {
              create: {
                author_id: user.userId,
                body: dto.body,
                created_at: now,
              },
            },
          },
          select: { id: true },
        });
        responseId = created.id;
        const to = authorParty(r.direction);
        const items = (await this.partyUsers(tx, r.window, to)).map(
          (userId) => ({
            userId,
            kind: 'review_response_received' as const,
            title: 'Réponse à une évaluation',
            body: `Une réponse a été publiée sur une évaluation de « ${r.window.event.name} ».`,
            link: this.linkFor(r.window, to),
            resourceType: 'review',
            resourceId: r.id,
            eventId: r.window.event_id,
            dedupeKey: `review-response:${responseId}`,
          }),
        );
        await notify(tx, items, user.userId);
      }
      const response = await tx.review_response.findUniqueOrThrow({
        where: { id: responseId },
        select: { id: true, body: true, version: true, updated_at: true },
      });
      return {
        id: response.id,
        reviewId: r.id,
        body: response.body,
        version: response.version,
        updatedAt: response.updated_at,
      };
    });
  }

  // ── Signalements et contestations ──────────────────────────────────────────────────────────

  /**
   * Signalement par une partie de la fenêtre : l'évaluation reçue (contestation) ou la réponse
   * faite à son évaluation. Un seul signalement ouvert par signalant et contenu.
   */
  async report(
    target: { reviewId: number } | { responseId: number },
    dto: ReviewReportDto,
    user: AuthUser,
  ) {
    const now = new Date();
    let reviewId: number;
    if ('responseId' in target) {
      const response = await this.prisma.review_response.findUnique({
        where: { id: target.responseId },
        select: { review_id: true },
      });
      if (!response) throw new NotFoundException('Réponse introuvable');
      reviewId = response.review_id;
    } else reviewId = target.reviewId;
    const responseId = 'responseId' in target ? target.responseId : null;

    return readCommitted(this.prisma, async (tx) => {
      const r = await this.lockedReview(tx, reviewId);
      const party = await this.reviews.partyOf(tx, r.window, user);
      if (party === null) throw new NotFoundException('Évaluation introuvable');
      // Destinataire : un avis non révélé ou invalidé n'existe pas pour lui (comme findOne)
      if (concealedFrom(party, r))
        throw new NotFoundException('Évaluation introuvable');
      // Contestation : par le destinataire ; réponse : par l'auteur de l'évaluation
      const allowed =
        responseId === null
          ? other(authorParty(r.direction))
          : authorParty(r.direction);
      if (party !== allowed)
        throw new ForbiddenException(
          responseId === null
            ? 'Seul le destinataire peut contester cette évaluation.'
            : 'Seul l’auteur de l’évaluation peut signaler cette réponse.',
        );
      if (r.status !== 'published')
        throw conflict(
          'Ce contenu n’est pas publié : aucun signalement possible.',
          'REVIEW_NOT_PUBLISHED',
        );
      if (responseId !== null && r.response?.hidden_at)
        throw conflict('Cette réponse est déjà masquée.', 'RESPONSE_HIDDEN');
      const openKey = `${responseId ? `p${responseId}` : `r${reviewId}`}:${user.userId}`;
      const existing = await tx.review_report.findUnique({
        where: { open_key: openKey },
        select: { id: true },
      });
      if (existing)
        throw conflict(
          'Vous avez déjà un signalement en cours sur ce contenu.',
          'REPORT_ALREADY_OPEN',
        );
      const created = await tx.review_report.create({
        data: {
          review_id: reviewId,
          response_id: responseId,
          reporter_id: user.userId,
          reason: dto.reason,
          explanation: dto.explanation ?? null,
          open_key: openKey,
          created_at: now,
        },
        select: { id: true, status: true, reason: true, created_at: true },
      });
      return {
        id: created.id,
        reviewId,
        responseId,
        reason: created.reason,
        status: created.status,
        createdAt: created.created_at,
      };
    });
  }

  /** Signalements déposés par le compte connecté, avec la décision (accessible au signalant). */
  async myReports(user: AuthUser) {
    const rows = await this.prisma.review_report.findMany({
      where: { reporter_id: user.userId },
      orderBy: { id: 'desc' },
      take: 100,
      select: {
        id: true,
        review_id: true,
        response_id: true,
        reason: true,
        explanation: true,
        status: true,
        decision_note: true,
        decided_at: true,
        created_at: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      reviewId: r.review_id,
      responseId: r.response_id,
      reason: r.reason,
      explanation: r.explanation,
      status: r.status,
      decisionNote: r.decision_note,
      decidedAt: r.decided_at,
      createdAt: r.created_at,
    }));
  }

  /**
   * Décisions de modération sur les contenus de l'utilisateur (son évaluation, sa réponse) :
   * action, motif et date, jamais l'identité du modérateur.
   */
  async decisionsAbout(reviewId: number, user: AuthUser) {
    const r = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: {
        direction: true,
        status: true,
        window: { select: WINDOW_SELECT },
      },
    });
    if (!r) throw new NotFoundException('Évaluation introuvable');
    const party = await this.reviews.partyOf(this.prisma, r.window, user);
    if (party === null || concealedFrom(party, r))
      throw new NotFoundException('Évaluation introuvable');
    const ownsReview = party === authorParty(r.direction);
    const rows = await this.prisma.review_moderation.findMany({
      where: {
        review_id: reviewId,
        response_id: ownsReview ? null : { not: null },
        action: { in: ['hide', 'restore'] },
      },
      orderBy: { id: 'asc' },
      select: {
        action: true,
        reason: true,
        created_at: true,
        response_id: true,
      },
    });
    return rows.map((m) => ({
      target: m.response_id ? 'response' : 'review',
      action: m.action,
      reason: m.reason,
      createdAt: m.created_at,
    }));
  }

  /**
   * Suivi de modération d'une association (lot 6d.2), équipe actuelle et admins : contestations
   * déposées par l'équipe sur les avis reçus (jamais celles d'un bénévole sur une réponse) et
   * décisions sur les réponses de l'association. Ni signalant, ni modérateur, ni bénévole.
   */
  async organizationModeration(
    organizationId: number,
    user: AuthUser,
    query: {
      kind?: 'reports' | 'decisions';
      cursor?: number;
      limit?: number;
    } = {},
  ) {
    await this.resourceAccess.assertCanManageOrganization(organizationId, user);
    const received = {
      direction: 'organization_review' as const,
      organization_id: organizationId,
    };
    // Pagination par curseur décroissant (convention des listes) ; sans `kind`, première page
    // des deux listes ; le curseur ne s'applique qu'à la liste demandée
    const take = Math.min(query.limit ?? 20, PAGE_MAX);
    const cursor = (k: 'reports' | 'decisions') =>
      query.kind === k && query.cursor ? { id: { lt: query.cursor } } : {};
    const wants = (k: 'reports' | 'decisions') =>
      !query.kind || query.kind === k;
    const [reports, decisions] = await Promise.all([
      !wants('reports')
        ? []
        : this.prisma.review_report.findMany({
            where: {
              response_id: null,
              review: received,
              ...cursor('reports'),
            },
            orderBy: { id: 'desc' },
            take: take + 1,
            select: {
              id: true,
              review_id: true,
              reporter_id: true,
              reason: true,
              explanation: true,
              status: true,
              decision_note: true,
              decided_at: true,
              created_at: true,
            },
          }),
      !wants('decisions')
        ? []
        : this.prisma.review_moderation.findMany({
            where: {
              response_id: { not: null },
              action: { in: ['hide', 'restore'] },
              review: received,
              ...cursor('decisions'),
            },
            orderBy: { id: 'desc' },
            take: take + 1,
            select: {
              id: true,
              review_id: true,
              action: true,
              reason: true,
              created_at: true,
            },
          }),
    ]);
    const reportPage = reports.slice(0, take);
    const decisionPage = decisions.slice(0, take);
    return {
      organizationId,
      reportsNextCursor:
        reports.length > take ? reportPage[reportPage.length - 1].id : null,
      decisionsNextCursor:
        decisions.length > take
          ? decisionPage[decisionPage.length - 1].id
          : null,
      reports: reportPage.map((r) => ({
        id: r.id,
        reviewId: r.review_id,
        responseId: null,
        reason: r.reason,
        explanation: r.explanation,
        status: r.status,
        decisionNote: r.decision_note,
        decidedAt: r.decided_at,
        createdAt: r.created_at,
        /** Déposée par le compte connecté (sinon : un autre membre de l'équipe) */
        mine: r.reporter_id === user.userId,
      })),
      decisions: decisionPage.map((m) => ({
        id: m.id,
        reviewId: m.review_id,
        target: 'response' as const,
        action: m.action,
        reason: m.reason,
        createdAt: m.created_at,
      })),
    };
  }

  // ── Administration ──────────────────────────────────────────────────────────────────────

  async listReports(query: ReportListQueryDto) {
    const take = Math.min(query.limit ?? 20, PAGE_MAX);
    const rows = await this.prisma.review_report.findMany({
      where: {
        ...(query.status === 'all' ? {} : { status: query.status ?? 'open' }),
        ...(query.target === 'review' ? { response_id: null } : {}),
        ...(query.target === 'response' ? { response_id: { not: null } } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: {
        id: true,
        review_id: true,
        response_id: true,
        reporter_id: true,
        reason: true,
        explanation: true,
        status: true,
        decision_note: true,
        decided_at: true,
        created_at: true,
        review: {
          select: {
            direction: true,
            status: true,
            window: {
              select: {
                event: { select: { id: true, name: true } },
                organization: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    const items = rows.slice(0, take).map((r) => ({
      id: r.id,
      reviewId: r.review_id,
      responseId: r.response_id,
      reporterId: r.reporter_id,
      reason: r.reason,
      explanation: r.explanation,
      status: r.status,
      decisionNote: r.decision_note,
      decidedAt: r.decided_at,
      createdAt: r.created_at,
      review: {
        direction: r.review.direction,
        status: r.review.status,
        event: r.review.window.event,
        organization: r.review.window.organization,
      },
    }));
    return {
      items,
      nextCursor: rows.length > take ? items[items.length - 1].id : null,
    };
  }

  /** Compteur global des dossiers en attente (administration, sans e-mail). */
  async openReportCounts() {
    const [reviews, responses] = await Promise.all([
      this.prisma.review_report.count({
        where: { status: 'open', response_id: null },
      }),
      this.prisma.review_report.count({
        where: { status: 'open', response_id: { not: null } },
      }),
    ]);
    return { open: reviews + responses, reviews, responses };
  }

  /** Dossier complet (admin) : auteurs, versions, réponse, signalements, journal de modération. */
  async adminReview(reviewId: number) {
    const r = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: {
        id: true,
        direction: true,
        status: true,
        author_id: true,
        criterion_1: true,
        criterion_2: true,
        criterion_3: true,
        comment: true,
        version: true,
        submitted_at: true,
        published_at: true,
        hidden_at: true,
        window: {
          select: {
            id: true,
            volunteer_id: true,
            eligible: true,
            opened_at: true,
            deadline_at: true,
            revealed_at: true,
            event: { select: { id: true, name: true } },
            organization: { select: { id: true, name: true } },
          },
        },
        revisions: {
          orderBy: { id: 'asc' },
          select: {
            author_id: true,
            criterion_1: true,
            criterion_2: true,
            criterion_3: true,
            comment: true,
            created_at: true,
          },
        },
        response: {
          select: {
            id: true,
            author_id: true,
            body: true,
            hidden_at: true,
            created_at: true,
            updated_at: true,
            revisions: {
              orderBy: { id: 'asc' },
              select: { author_id: true, body: true, created_at: true },
            },
          },
        },
        reports: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            response_id: true,
            reporter_id: true,
            reason: true,
            explanation: true,
            status: true,
            decided_by_id: true,
            decision_note: true,
            decided_at: true,
            created_at: true,
          },
        },
        moderation: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            response_id: true,
            report_id: true,
            action: true,
            reason: true,
            actor_id: true,
            created_at: true,
          },
        },
      },
    });
    if (!r) throw new NotFoundException('Évaluation introuvable');
    const ids = [
      r.author_id,
      r.window.volunteer_id,
      r.response?.author_id,
      ...r.revisions.map((v) => v.author_id),
      ...(r.response?.revisions.map((v) => v.author_id) ?? []),
      ...r.reports.flatMap((p) => [p.reporter_id, p.decided_by_id]),
      ...r.moderation.map((m) => m.actor_id),
    ].filter((id): id is number => typeof id === 'number');
    const people = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: NAME_SELECT,
    });
    const nameOf = new Map(people.map((p) => [p.id, displayName(p)]));
    const who = (id: number | null | undefined) =>
      id ? { id, name: nameOf.get(id) ?? `Compte n°${id}` } : null;
    const scores = (row: {
      criterion_1: number;
      criterion_2: number;
      criterion_3: number;
    }) => fromColumns(r.direction, row);
    return {
      id: r.id,
      direction: r.direction,
      status: r.status,
      author: who(r.author_id),
      volunteer: who(r.window.volunteer_id),
      event: r.window.event,
      organization: r.window.organization,
      window: {
        id: r.window.id,
        eligible: r.window.eligible,
        openedAt: r.window.opened_at,
        deadlineAt: r.window.deadline_at,
        revealedAt: r.window.revealed_at,
      },
      criteria: scores(r),
      comment: r.comment,
      version: r.version,
      submittedAt: r.submitted_at,
      publishedAt: r.published_at,
      hiddenAt: r.hidden_at,
      revisions: r.revisions.map((v) => ({
        author: who(v.author_id),
        criteria: scores(v),
        comment: v.comment,
        createdAt: v.created_at,
      })),
      response: r.response
        ? {
            id: r.response.id,
            author: who(r.response.author_id),
            body: r.response.body,
            hiddenAt: r.response.hidden_at,
            createdAt: r.response.created_at,
            updatedAt: r.response.updated_at,
            revisions: r.response.revisions.map((v) => ({
              author: who(v.author_id),
              body: v.body,
              createdAt: v.created_at,
            })),
          }
        : null,
      reports: r.reports.map((p) => ({
        id: p.id,
        responseId: p.response_id,
        reporter: who(p.reporter_id),
        reason: p.reason,
        explanation: p.explanation,
        status: p.status,
        decidedBy: who(p.decided_by_id),
        decisionNote: p.decision_note,
        decidedAt: p.decided_at,
        createdAt: p.created_at,
      })),
      moderation: r.moderation.map((m) => ({
        id: m.id,
        responseId: m.response_id,
        reportId: m.report_id,
        action: m.action,
        reason: m.reason,
        actor: who(m.actor_id),
        createdAt: m.created_at,
      })),
    };
  }

  /**
   * Masque ou rétablit une évaluation ou une réponse (admin), motif obligatoire, journalisé.
   * Le statut dérivé de l'évaluation est recalculé (agrégats à jour).
   */
  async moderate(
    target: { reviewId: number } | { responseId: number },
    dto: ModerationDto,
    admin: AuthUser,
    reportId: number | null = null,
  ) {
    const now = new Date();
    const reviewId =
      'reviewId' in target
        ? target.reviewId
        : (
            await this.prisma.review_response.findUnique({
              where: { id: target.responseId },
              select: { review_id: true },
            })
          )?.review_id;
    if (!reviewId) throw new NotFoundException('Réponse introuvable');
    return readCommitted(this.prisma, (tx) =>
      this.moderateTx(
        tx,
        reviewId,
        'responseId' in target ? target.responseId : null,
        dto,
        admin,
        reportId,
        now,
      ),
    );
  }

  private async moderateTx(
    tx: Tx,
    reviewId: number,
    responseId: number | null,
    dto: ModerationDto,
    admin: AuthUser,
    reportId: number | null,
    now: Date,
  ) {
    const r = await this.lockedReview(tx, reviewId);
    const hiddenAt =
      responseId === null ? r.hidden_at : (r.response?.hidden_at ?? null);
    if (responseId !== null && r.response?.id !== responseId)
      throw new NotFoundException('Réponse introuvable');
    if (dto.action === 'hide' && hiddenAt)
      throw conflict('Ce contenu est déjà masqué.', 'ALREADY_HIDDEN');
    if (dto.action === 'restore' && !hiddenAt)
      throw conflict('Ce contenu n’est pas masqué.', 'NOT_HIDDEN');
    const nextHidden = dto.action === 'hide' ? now : null;
    if (responseId === null)
      await tx.review.update({
        where: { id: reviewId },
        data: {
          hidden_at: nextHidden,
          status: deriveStatus(r.window.eligible, {
            published_at: r.published_at,
            hidden_at: nextHidden,
          }),
        },
      });
    else
      await tx.review_response.update({
        where: { id: responseId },
        data: { hidden_at: nextHidden },
      });
    const log = await tx.review_moderation.create({
      data: {
        review_id: reviewId,
        response_id: responseId,
        report_id: reportId,
        action: dto.action,
        reason: dto.reason,
        actor_id: admin.userId,
        created_at: now,
      },
      select: { id: true },
    });
    // Auteur du contenu prévenu (l'équipe pour l'association), sans contenu ni modérateur
    const owner =
      responseId === null
        ? authorParty(r.direction)
        : other(authorParty(r.direction));
    const what = responseId === null ? 'votre évaluation' : 'votre réponse';
    await notify(
      tx,
      await this.moderationNotice(
        tx,
        r.window,
        owner,
        reviewId,
        `review-moderation:${log.id}`,
        dto.action === 'hide'
          ? `La modération a masqué ${what} pour « ${r.window.event.name} ».`
          : `La modération a rétabli ${what} pour « ${r.window.event.name} ».`,
      ),
      admin.userId,
    );
    return { reviewId, responseId, action: dto.action, hidden: !!nextHidden };
  }

  /**
   * Traitement d'un signalement : rejet (contenu inchangé) ou maintien (contenu masqué s'il ne
   * l'est pas déjà). Décision, motif et auteur journalisés ; le signalant est prévenu.
   */
  async decideReport(
    reportId: number,
    dto: ReportDecisionDto,
    admin: AuthUser,
  ) {
    const now = new Date();
    const head = await this.prisma.review_report.findUnique({
      where: { id: reportId },
      select: { review_id: true },
    });
    if (!head) throw new NotFoundException('Signalement introuvable');
    return readCommitted(this.prisma, async (tx) => {
      const r = await this.lockedReview(tx, head.review_id);
      const report = await tx.review_report.findUniqueOrThrow({
        where: { id: reportId },
        select: { status: true, response_id: true, reporter_id: true },
      });
      if (report.status !== 'open')
        throw conflict(
          'Ce signalement a déjà été traité.',
          'REPORT_ALREADY_DECIDED',
        );
      const upheld = dto.decision === 'uphold';
      await tx.review_report.update({
        where: { id: reportId },
        data: {
          status: upheld ? 'upheld' : 'rejected',
          open_key: null,
          decided_by_id: admin.userId,
          decision_note: dto.note,
          decided_at: now,
        },
      });
      await tx.review_moderation.create({
        data: {
          review_id: r.id,
          response_id: report.response_id,
          report_id: reportId,
          action: upheld
            ? review_moderation_action.report_upheld
            : review_moderation_action.report_rejected,
          reason: dto.note,
          actor_id: admin.userId,
          created_at: now,
        },
      });
      const hiddenAt =
        report.response_id === null ? r.hidden_at : r.response?.hidden_at;
      if (upheld && !hiddenAt)
        await this.moderateTx(
          tx,
          r.id,
          report.response_id,
          { action: 'hide', reason: dto.note },
          admin,
          reportId,
          now,
        );
      if (report.reporter_id)
        await notify(
          tx,
          [
            {
              userId: report.reporter_id,
              kind: 'review_moderation',
              title: 'Signalement traité',
              body: upheld
                ? `Votre signalement concernant « ${r.window.event.name} » a été retenu.`
                : `Votre signalement concernant « ${r.window.event.name} » a été rejeté.`,
              link: this.linkFor(
                r.window,
                report.reporter_id === r.window.volunteer_id
                  ? 'volunteer'
                  : 'organization',
              ),
              resourceType: 'review_report',
              resourceId: reportId,
              eventId: r.window.event_id,
              dedupeKey: `review-report:${reportId}`,
            },
          ],
          admin.userId,
        );
      return { id: reportId, status: upheld ? 'upheld' : 'rejected' };
    });
  }
}
