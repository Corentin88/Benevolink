import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  event_status,
  organization_status,
  review_direction,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { readCommitted } from 'src/schedule/transaction';
import { conflict } from 'src/schedule/schedule.service';
import { validatedByOther } from 'src/karma/karma-rules';
import { eventTeam, notify, NotificationInput } from 'src/notification/notify';
import {
  CRITERIA,
  deriveStatus,
  fromColumns,
  revealDue,
  ReputationRow,
  Scores,
  summarize,
  toColumns,
  windowBounds,
  submitState,
} from './review-rules';
import type {
  OrganizationReviewDto,
  ReviewListQueryDto,
  UpdateReviewDto,
  VolunteerReviewDto,
} from './dto/review.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

/** Liens internes des notifications (écrans dédiés au jalon 6d). */
export const REVIEW_LINKS = {
  volunteer: '/mon-engagement/evaluations',
  team: (eventId: number) => `/feedback/${eventId}`,
  organization: (id: number) => `/club/${id}/gestion/reputation/avis`,
};

const PAGE_MAX = 50;
/** « Évaluations à faire » : événements dont l'échéance est passée depuis 60 jours au plus */
const ORGANIZER_HISTORY_DAYS = 60;
const BATCH = 200;

/** Mois de publication seul : aucune date précise ni événement côté public (réidentification). */
const monthOf = (d: Date | null) => (d ? d.toISOString().slice(0, 7) : null);

const REVIEW_SELECT = {
  id: true,
  window_id: true,
  direction: true,
  organization_id: true,
  volunteer_id: true,
  author_id: true,
  criterion_1: true,
  criterion_2: true,
  criterion_3: true,
  comment: true,
  status: true,
  version: true,
  submitted_at: true,
  updated_at: true,
  published_at: true,
  hidden_at: true,
} as const;

type ReviewRow = Prisma.reviewGetPayload<{ select: typeof REVIEW_SELECT }>;

const RESPONSE_SELECT = {
  id: true,
  body: true,
  version: true,
  hidden_at: true,
  created_at: true,
  updated_at: true,
} as const;

/** Partie d'une fenêtre : le bénévole, ou l'équipe actuelle de l'association. */
export type Party = 'volunteer' | 'organization';

/** Auteur d'un sens d'évaluation / destinataire. */
export const authorParty = (d: review_direction): Party =>
  d === review_direction.volunteer_review ? 'organization' : 'volunteer';

/**
 * Lot 6c — évaluations réciproques (BL-EVAL-01..04).
 *
 * Fenêtre par bénévole et événement (`review_window`) : ouverte quand l'événement est `end`
 * et qu'une participation du bénévole est validée par un autre que lui (même règle que le
 * karma, `validatedByOther`) ; échéance = ouverture + 30 j, figée à la création (aucune
 * prolongation par correction). Verrou de la ligne fenêtre (FOR UPDATE) : point de
 * sérialisation des dépôts, modifications, révélations et changements d'éligibilité.
 *
 * Révélation : les deux avis déposés, ou échéance atteinte (passage du cycle de vie, chaque
 * minute et au démarrage : reprise garantie, idempotente). Avant révélation, seul l'auteur voit
 * son avis. Aucun effet sur le karma, les badges ni les candidatures.
 */
@Injectable()
export class ReviewService {
  private readonly logger = new Logger(ReviewService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  // ── Fenêtres ────────────────────────────────────────────────────────────────────────────

  async lockWindow(tx: Tx, id: number) {
    await tx.$queryRaw`SELECT id FROM review_window WHERE id = ${id} FOR UPDATE`;
  }

  /** Première validation éligible de présence du bénévole sur l'événement, ou null. */
  private async firstValidation(tx: Tx, userId: number, eventId: number) {
    const facts = await tx.karma_event.findMany({
      where: {
        user_id: userId,
        kind: 'participation',
        status: 'confirmed',
        slot: { task: { event_id: eventId } },
      },
      select: {
        id: true,
        user_id: true,
        kind: true,
        status: true,
        assignment_id: true,
        decided_by_id: true,
        decided_at: true,
        created_at: true,
      },
    });
    const times = facts
      .filter(validatedByOther)
      .map((f) => (f.decided_at ?? f.created_at).getTime());
    return times.length ? new Date(Math.min(...times)) : null;
  }

  /**
   * Aligne la fenêtre d'un bénévole sur un événement, DANS la transaction appelante (pointage,
   * correction, rattrapage) : ouverture, invalidation ou rétablissement, révélation due.
   * Aucun verrou parent : aucune clé étrangère vers `user`.
   */
  async syncWindow(tx: Tx, volunteerId: number, eventId: number, now: Date) {
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: {
        status: true,
        closed_at: true,
        end: true,
        organization_id: true,
      },
    });
    if (!event?.organization_id) return null;
    const account = await tx.user.findUnique({
      where: { id: volunteerId },
      select: { deleted_at: true },
    });
    const first =
      event.status === event_status.end && account && !account.deleted_at
        ? await this.firstValidation(tx, volunteerId, eventId)
        : null;
    const key = {
      event_id_volunteer_id: { event_id: eventId, volunteer_id: volunteerId },
    };
    let window = await tx.review_window.findUnique({
      where: key,
      select: { id: true },
    });
    let opened = false;
    if (!window) {
      if (!first) return null;
      const { count } = await tx.review_window.createMany({
        data: [
          {
            event_id: eventId,
            organization_id: event.organization_id,
            volunteer_id: volunteerId,
            ...windowBounds(event.closed_at ?? event.end ?? now, first),
          },
        ],
        skipDuplicates: true,
      });
      opened = count > 0;
      window = await tx.review_window.findUniqueOrThrow({
        where: key,
        select: { id: true },
      });
    }
    await this.lockWindow(tx, window.id);
    await this.refresh(tx, window.id, now, {
      eligible: first !== null,
      opened,
    });
    return window.id;
  }

  /**
   * Sous verrou de la fenêtre : éligibilité, statut dérivé de chaque avis, révélation due et
   * notifications associées (clés stables : un rejeu ne crée aucun doublon).
   */
  async refresh(
    tx: Tx,
    windowId: number,
    now: Date,
    options: { eligible?: boolean; opened?: boolean } = {},
  ) {
    const w = await tx.review_window.findUniqueOrThrow({
      where: { id: windowId },
      select: {
        id: true,
        event_id: true,
        organization_id: true,
        volunteer_id: true,
        deadline_at: true,
        eligible: true,
        revealed_at: true,
        event: { select: { name: true } },
        reviews: {
          select: {
            id: true,
            direction: true,
            status: true,
            published_at: true,
            hidden_at: true,
          },
        },
      },
    });
    const eligible = options.eligible ?? w.eligible;
    const reveal = revealDue(
      w,
      w.reviews.map((r) => r.direction),
      now,
    );
    if (eligible !== w.eligible || (reveal && !w.revealed_at))
      await tx.review_window.update({
        where: { id: w.id },
        data: {
          eligible,
          ...(reveal && !w.revealed_at ? { revealed_at: now } : {}),
        },
      });
    const published: typeof w.reviews = [];
    for (const r of w.reviews) {
      const publishedAt = r.published_at ?? (reveal && eligible ? now : null);
      const status = deriveStatus(eligible, {
        published_at: publishedAt,
        hidden_at: r.hidden_at,
      });
      if (publishedAt !== r.published_at || status !== r.status)
        await tx.review.update({
          where: { id: r.id },
          data: { published_at: publishedAt, status },
        });
      if (!r.published_at && publishedAt) published.push(r);
    }

    const items: NotificationInput[] = [];
    const team = async () =>
      (await eventTeam(tx, w.event_id)).filter((id) => id !== w.volunteer_id);
    // Lot 7f : évaluation des bénévoles confiée aussi aux délégués de l'événement
    const evaluators = async () =>
      (await eventTeam(tx, w.event_id, { delegates: true })).filter(
        (id) => id !== w.volunteer_id,
      );
    const base = {
      resourceType: 'review_window',
      resourceId: w.id,
      eventId: w.event_id,
    };
    if (options.opened && eligible && w.deadline_at > now && w.volunteer_id) {
      const ownTeam = await this.isMember(
        tx,
        w.organization_id,
        w.volunteer_id,
      );
      if (!ownTeam)
        items.push({
          ...base,
          userId: w.volunteer_id,
          kind: 'review_available',
          title: 'Évaluation disponible',
          body: `Vous pouvez évaluer l’association pour « ${w.event.name} ».`,
          link: REVIEW_LINKS.volunteer,
          dedupeKey: `review-available:${w.id}`,
        });
      for (const userId of await evaluators())
        items.push({
          ...base,
          userId,
          kind: 'review_available',
          title: 'Évaluations à faire',
          body: `Des bénévoles de « ${w.event.name} » peuvent être évalués.`,
          link: REVIEW_LINKS.team(w.event_id),
          dedupeKey: `review-available-event:${w.event_id}`,
        });
    }
    for (const r of published) {
      const toVolunteer = r.direction === review_direction.volunteer_review;
      const recipients = toVolunteer
        ? w.volunteer_id
          ? [w.volunteer_id]
          : []
        : await team();
      for (const userId of recipients)
        items.push({
          ...base,
          resourceType: 'review',
          resourceId: r.id,
          userId,
          kind: 'review_published',
          title: 'Évaluation publiée',
          body: toVolunteer
            ? `L’évaluation reçue pour « ${w.event.name} » est disponible.`
            : `Un avis de bénévole sur « ${w.event.name} » est publié.`,
          link: toVolunteer
            ? REVIEW_LINKS.volunteer
            : REVIEW_LINKS.organization(w.organization_id),
          dedupeKey: `review-published:${r.id}`,
        });
    }
    if (items.length) await notify(tx, items);
    return { eligible, revealed: reveal };
  }

  /** Ouvre les fenêtres des participants d'un événement clôturé (après commit de la clôture). */
  async openForEvent(eventId: number, now = new Date()) {
    const facts = await this.prisma.karma_event.findMany({
      where: {
        kind: 'participation',
        status: 'confirmed',
        slot: { task: { event_id: eventId } },
      },
      select: { user_id: true },
      distinct: ['user_id'],
    });
    for (const { user_id } of facts)
      await readCommitted(this.prisma, (tx) =>
        this.syncWindow(tx, user_id, eventId, now),
      );
  }

  async openForEventSafely(eventId: number) {
    try {
      await this.openForEvent(eventId);
    } catch (error) {
      // Rattrapage au prochain passage du cycle de vie
      this.logger.error(`Ouverture des évaluations ${eventId}`, error);
    }
  }

  /**
   * Passage du cycle de vie (démarrage + chaque minute) : fenêtres manquantes (clôture ou
   * validation non suivies d'ouverture, redémarrage) puis révélations arrivées à échéance.
   */
  async processDue(now = new Date()) {
    // Parcours complet par curseur (aucune limite d'ancienneté) : un élément en échec est
    // journalisé puis dépassé, il ne bloque jamais les suivants ; repris au passage suivant.
    let opened = 0;
    let cursor = { event: 0, user: 0 };
    for (;;) {
      const missing = await this.prisma.$queryRaw<
        { user_id: number; event_id: number }[]
      >`
        SELECT DISTINCT ke.user_id, t.event_id
        FROM karma_event ke
        JOIN task_slot s ON s.id = ke.slot_id
        JOIN task t ON t.id = s.task_id
        JOIN event e ON e.id = t.event_id
        JOIN \`user\` u ON u.id = ke.user_id
        WHERE ke.kind = 'participation' AND ke.status = 'confirmed'
          AND (ke.decided_by_id IS NULL OR ke.decided_by_id <> ke.user_id)
          AND e.status = 'end' AND e.organization_id IS NOT NULL
          AND u.deleted_at IS NULL
          AND (t.event_id > ${cursor.event}
            OR (t.event_id = ${cursor.event} AND ke.user_id > ${cursor.user}))
          AND NOT EXISTS (
            SELECT 1 FROM review_window w
            WHERE w.event_id = t.event_id AND w.volunteer_id = ke.user_id)
        ORDER BY t.event_id, ke.user_id
        LIMIT ${BATCH}`;
      for (const p of missing)
        await this.safely(`fenêtre ${p.event_id}/${p.user_id}`, () =>
          readCommitted(this.prisma, (tx) =>
            this.syncWindow(tx, Number(p.user_id), Number(p.event_id), now),
          ),
        );
      opened += missing.length;
      if (missing.length < BATCH) break;
      const last = missing[missing.length - 1];
      cursor = { event: Number(last.event_id), user: Number(last.user_id) };
    }
    let revealed = 0;
    let lastId = 0;
    for (;;) {
      const due = await this.prisma.review_window.findMany({
        where: {
          revealed_at: null,
          deadline_at: { lte: now },
          id: { gt: lastId },
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      for (const { id } of due)
        await this.safely(`révélation ${id}`, () =>
          readCommitted(this.prisma, async (tx) => {
            await this.lockWindow(tx, id);
            await this.refresh(tx, id, now);
          }),
        );
      revealed += due.length;
      if (due.length < BATCH) break;
      lastId = due[due.length - 1].id;
    }
    return { opened, revealed };
  }

  private async safely(label: string, fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (error) {
      this.logger.error(`Évaluations : ${label}`, error);
    }
  }

  // ── Droits ──────────────────────────────────────────────────────────────────────────────

  async isMember(db: Db, organizationId: number, userId: number) {
    const count = await db.organization.count({
      where: {
        id: organizationId,
        ...ResourceAccessService.managedOrganizationsWhere(userId),
      },
    });
    return count > 0;
  }

  /**
   * Partie de l'utilisateur dans une fenêtre : le bénévole, ou un membre ACTUEL de l'équipe
   * (propriétaire / gestionnaire ; un admin non membre n'est pas une partie).
   */
  async partyOf(
    db: Db,
    w: {
      organization_id: number;
      volunteer_id: number | null;
      event_id?: number;
    },
    user: AuthUser,
    /** Lot 7a : évaluation d'un bénévole, le principal et les co-organisateurs de l'événement
     * agissent pour l'association (jamais pour répondre ou signaler au nom de l'association) */
    delegated = false,
  ): Promise<Party | null> {
    if (w.volunteer_id === user.userId) return 'volunteer';
    if (await this.isMember(db, w.organization_id, user.userId))
      return 'organization';
    if (delegated && w.event_id !== undefined) {
      const role = await this.resourceAccess.eventRole(
        w.event_id,
        user.userId,
        db,
      );
      if (role?.capabilities.has('reviews')) return 'organization';
    }
    return null;
  }

  /** Équipe actuelle de l'association de l'événement (admin non membre refusé). */
  private async assertTeamOfEvent(eventId: number, user: AuthUser) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        name: true,
        end: true,
        organization_id: true,
        organization: {
          select: ResourceAccessService.organizationAccessSelect(user),
        },
      },
    });
    if (!event) throw new NotFoundException('Événement introuvable');
    // Membre actuel, ou principal / co-organisateur de l'événement (lot 7a) ; admin non membre refusé
    const role = this.resourceAccess.isOrganizationManager(
      event.organization,
      user,
    )
      ? null
      : await this.resourceAccess.eventRole(eventId, user.userId);
    if (role !== null && !role?.capabilities.has('reviews'))
      throw new ForbiddenException(
        "Cet événement n'appartient pas à l'une de vos associations",
      );
    return event;
  }

  // ── Dépôt et modification ────────────────────────────────────────────────────────────────

  /** L'association évalue un bénévole (au nom de l'association, auteur conservé). */
  async submitVolunteerReview(
    eventId: number,
    volunteerId: number,
    dto: VolunteerReviewDto,
    user: AuthUser,
  ) {
    if (volunteerId === user.userId)
      throw conflict(
        'Vous ne pouvez pas vous évaluer vous-même.',
        'SELF_REVIEW',
      );
    await this.assertTeamOfEvent(eventId, user);
    return this.submit(eventId, volunteerId, 'volunteer_review', dto, user);
  }

  /** Le bénévole évalue l'association de l'événement. */
  async submitOrganizationReview(
    eventId: number,
    dto: OrganizationReviewDto,
    user: AuthUser,
  ) {
    return this.submit(eventId, user.userId, 'organization_review', dto, user);
  }

  private async submit(
    eventId: number,
    volunteerId: number,
    direction: review_direction,
    dto: VolunteerReviewDto | OrganizationReviewDto,
    user: AuthUser,
  ) {
    const now = new Date();
    const id = await readCommitted(this.prisma, async (tx) => {
      const window = await tx.review_window.findUnique({
        where: {
          event_id_volunteer_id: {
            event_id: eventId,
            volunteer_id: volunteerId,
          },
        },
        select: { id: true },
      });
      if (!window)
        throw new NotFoundException(
          'Aucune évaluation possible pour cette participation',
        );
      await this.lockWindow(tx, window.id);
      const w = await tx.review_window.findUniqueOrThrow({
        where: { id: window.id },
        select: {
          id: true,
          event_id: true,
          organization_id: true,
          volunteer_id: true,
          eligible: true,
          deadline_at: true,
          reviews: { where: { direction }, select: { id: true } },
        },
      });
      // Droits relus sous verrou (gestionnaire retiré entre-temps)
      const party = await this.partyOf(
        tx,
        w,
        user,
        direction === 'volunteer_review',
      );
      if (direction === 'volunteer_review' && party !== 'organization')
        throw new ForbiddenException(
          "Cet événement n'appartient pas à l'une de vos associations",
        );
      if (direction === 'organization_review') {
        if (party !== 'volunteer')
          throw new NotFoundException(
            'Aucune évaluation possible pour cette participation',
          );
        if (await this.isMember(tx, w.organization_id, user.userId))
          throw conflict(
            'Vous ne pouvez pas évaluer une association que vous gérez.',
            'OWN_ORGANIZATION',
          );
      }
      this.assertOpen(w, now);
      if (w.reviews.length)
        throw conflict(
          'Une évaluation a déjà été déposée pour cette participation.',
          'REVIEW_ALREADY_SUBMITTED',
        );
      const columns = toColumns(direction, dto as unknown as Scores);
      const created = await tx.review.create({
        data: {
          window_id: w.id,
          direction,
          organization_id: w.organization_id,
          volunteer_id: w.volunteer_id,
          author_id: user.userId,
          ...columns,
          comment: dto.comment?.trim() || null,
          submitted_at: now,
          updated_at: now,
          revisions: {
            create: {
              author_id: user.userId,
              ...columns,
              comment: dto.comment?.trim() || null,
              created_at: now,
            },
          },
        },
        select: { id: true },
      });
      await this.refresh(tx, w.id, now);
      return created.id;
    });
    return this.ownView(id);
  }

  private assertOpen(w: { eligible: boolean; deadline_at: Date }, now: Date) {
    if (!w.eligible)
      throw conflict(
        'Cette participation n’ouvre plus droit à évaluation.',
        'REVIEW_NOT_ELIGIBLE',
      );
    if (w.deadline_at <= now)
      throw conflict(
        'Le délai d’évaluation de cette participation est dépassé.',
        'REVIEW_WINDOW_CLOSED',
      );
  }

  /**
   * Modification par la partie auteure (bénévole, ou équipe actuelle pour l'association)
   * tant que l'avis n'est pas révélé et que le délai court. Chaque version est journalisée.
   */
  async update(reviewId: number, dto: UpdateReviewDto, user: AuthUser) {
    const now = new Date();
    const head = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: { window_id: true, direction: true },
    });
    if (!head) throw new NotFoundException('Évaluation introuvable');
    const names = CRITERIA[head.direction] as readonly string[];
    const all = [
      'punctuality',
      'communication',
      'commitment',
      'organization',
      'welcome',
    ] as const;
    const scores: Scores = {};
    for (const key of all) {
      const value = dto[key];
      if (names.includes(key)) {
        if (value === undefined)
          throw new BadRequestException(`Critère « ${key} » obligatoire`);
        scores[key] = value;
      } else if (value !== undefined)
        throw new BadRequestException(`Critère « ${key} » non applicable`);
    }
    await readCommitted(this.prisma, async (tx) => {
      await this.lockWindow(tx, head.window_id);
      const r = await tx.review.findUniqueOrThrow({
        where: { id: reviewId },
        select: {
          ...REVIEW_SELECT,
          window: {
            select: {
              event_id: true,
              organization_id: true,
              volunteer_id: true,
              eligible: true,
              deadline_at: true,
            },
          },
        },
      });
      const party = await this.partyOf(
        tx,
        r.window,
        user,
        r.direction === 'volunteer_review',
      );
      if (party !== authorParty(r.direction))
        throw new NotFoundException('Évaluation introuvable');
      this.assertOpen(r.window, now);
      if (r.status !== 'pending')
        throw conflict(
          'Cette évaluation est publiée : elle ne peut plus être modifiée.',
          'REVIEW_LOCKED',
        );
      if (r.version !== dto.version)
        throw conflict(
          'Cette évaluation a été modifiée entre-temps. Rechargez-la.',
          'STALE_REVIEW',
        );
      const columns = toColumns(r.direction, scores);
      await tx.review.update({
        where: { id: r.id },
        data: {
          ...columns,
          comment: dto.comment?.trim() || null,
          version: { increment: 1 },
          updated_at: now,
          revisions: {
            create: {
              author_id: user.userId,
              ...columns,
              comment: dto.comment?.trim() || null,
              created_at: now,
            },
          },
        },
      });
    });
    return this.ownView(reviewId);
  }

  // ── Présentation ──────────────────────────────────────────────────────────────────────────

  private presentContent(r: ReviewRow) {
    const criteria = fromColumns(r.direction, r);
    return {
      criteria,
      overall: (r.criterion_1 + r.criterion_2 + r.criterion_3) / 3,
      comment: r.comment,
    };
  }

  private presentResponse(
    response: Prisma.review_responseGetPayload<{
      select: typeof RESPONSE_SELECT;
    }> | null,
    full: boolean,
  ) {
    if (!response) return null;
    if (response.hidden_at && !full) return { hidden: true as const };
    return {
      id: response.id,
      body: response.body,
      version: response.version,
      hidden: response.hidden_at !== null,
      createdAt: response.created_at,
      updatedAt: response.updated_at,
    };
  }

  /** Vue de l'auteur (sa propre évaluation, quel que soit l'état). */
  private async ownView(reviewId: number) {
    const r = await this.prisma.review.findUniqueOrThrow({
      where: { id: reviewId },
      select: {
        ...REVIEW_SELECT,
        window: { select: { deadline_at: true } },
        response: { select: RESPONSE_SELECT },
      },
    });
    return this.authorView(r);
  }

  private authorView(
    r: ReviewRow & {
      window: { deadline_at: Date };
      response: Prisma.review_responseGetPayload<{
        select: typeof RESPONSE_SELECT;
      }> | null;
    },
  ) {
    return {
      id: r.id,
      direction: r.direction,
      status: r.status,
      version: r.version,
      ...this.presentContent(r),
      submittedAt: r.submitted_at,
      updatedAt: r.updated_at,
      publishedAt: r.published_at,
      deadlineAt: r.window.deadline_at,
      response:
        r.status === 'published' || r.status === 'hidden'
          ? this.presentResponse(r.response, false)
          : null,
    };
  }

  /** Vue du destinataire : contenu seulement une fois publié ; masqué = état seul. */
  private recipientView(
    r: ReviewRow & {
      response: Prisma.review_responseGetPayload<{
        select: typeof RESPONSE_SELECT;
      }> | null;
    },
  ) {
    if (r.status === 'hidden')
      return { id: r.id, direction: r.direction, status: r.status };
    if (r.status !== 'published') return null;
    return {
      id: r.id,
      direction: r.direction,
      status: r.status,
      ...this.presentContent(r),
      publishedAt: r.published_at,
      response: this.presentResponse(r.response, true),
    };
  }

  /** Une évaluation, vue par une partie de la fenêtre (404 sinon, sans fuite avant révélation). */
  async findOne(reviewId: number, user: AuthUser) {
    const r = await this.prisma.review.findUnique({
      where: { id: reviewId },
      select: {
        ...REVIEW_SELECT,
        window: {
          select: {
            event_id: true,
            organization_id: true,
            volunteer_id: true,
            deadline_at: true,
          },
        },
        response: { select: RESPONSE_SELECT },
      },
    });
    if (!r) throw new NotFoundException('Évaluation introuvable');
    const party = await this.partyOf(
      this.prisma,
      r.window,
      user,
      r.direction === 'volunteer_review',
    );
    if (party === null) throw new NotFoundException('Évaluation introuvable');
    if (party === authorParty(r.direction)) return this.authorView(r);
    const view = this.recipientView(r);
    if (!view) throw new NotFoundException('Évaluation introuvable');
    return view;
  }

  // ── Listes ──────────────────────────────────────────────────────────────────────────────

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
    const event = await this.assertTeamOfEvent(eventId, user);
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
          review: review ? this.authorView(review) : null,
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
        given: given ? this.authorView(given) : null,
        received: received ? this.recipientView(received) : null,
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
      ReviewService.summaries(this.prisma, 'volunteer_review', [
        user.userId,
      ]).then((m) => m.get(user.userId)!),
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
      await ReviewService.summaries(this.prisma, 'organization_review', [
        organizationId,
      ])
    ).get(organizationId)!;
    const items = rows.slice(0, take).map((r) => ({
      id: r.id,
      ...this.presentContent(r),
      publishedMonth: monthOf(r.published_at),
      response: this.presentResponse(r.response, member),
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
      await ReviewService.summaries(this.prisma, 'volunteer_review', [
        volunteerId,
      ])
    ).get(volunteerId)!;
    const items = rows.slice(0, take).map((r) => ({
      id: r.id,
      ...this.presentContent(r),
      organization: r.window.organization,
      publishedMonth: monthOf(r.published_at),
      response: this.presentResponse(r.response, false),
    }));
    return {
      volunteerId,
      summary,
      items,
      nextCursor: rows.length > take ? items[items.length - 1].id : null,
    };
  }

  /**
   * Agrégats de réputation en une requête groupée (aucune requête par ligne) : avis publiés
   * seulement (en attente, masqués et invalidés exclus par leur statut).
   */
  static async summaries(
    db: Db,
    direction: review_direction,
    ownerIds: number[],
  ) {
    const field =
      direction === 'volunteer_review' ? 'volunteer_id' : 'organization_id';
    const ids = [...new Set(ownerIds)];
    const groups = ids.length
      ? await db.review.groupBy({
          by: [field],
          where: { direction, status: 'published', [field]: { in: ids } },
          _count: { _all: true },
          _avg: { criterion_1: true, criterion_2: true, criterion_3: true },
        })
      : [];
    const rows = new Map<number, ReputationRow>();
    for (const g of groups) {
      const owner = (g as Record<string, unknown>)[field] as number;
      rows.set(owner, {
        count: g._count._all,
        avg1: g._avg.criterion_1,
        avg2: g._avg.criterion_2,
        avg3: g._avg.criterion_3,
      });
    }
    return new Map(ids.map((id) => [id, summarize(direction, rows.get(id))]));
  }
}
