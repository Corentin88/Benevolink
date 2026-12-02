import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import { event_status, review_direction } from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { readCommitted } from 'src/utils/transactions';
import { conflict } from 'src/utils/http-errors';
import { validatedByOther } from 'src/karma/karma-rules';
import { eventTeam, notify, NotificationInput } from 'src/notification/notify';
import {
  CRITERIA,
  deriveStatus,
  revealDue,
  Scores,
  toColumns,
  windowBounds,
} from './review-rules';
import type {
  OrganizationReviewDto,
  UpdateReviewDto,
  VolunteerReviewDto,
} from './dto/review.dto';

import {
  REVIEW_SELECT,
  RESPONSE_SELECT,
  authorView,
  recipientView,
} from './review-presentation';
type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

/** Liens internes des notifications (écrans dédiés au jalon 6d). */
export const REVIEW_LINKS = {
  volunteer: '/mon-engagement/evaluations',
  team: (eventId: number) => `/feedback/${eventId}`,
  organization: (id: number) => `/club/${id}/gestion/reputation/avis`,
};

const BATCH = 200;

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
  async assertTeamOfEvent(eventId: number, user: AuthUser) {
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
    return authorView(r);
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
    if (party === authorParty(r.direction)) return authorView(r);
    const view = recipientView(r);
    if (!view) throw new NotFoundException('Évaluation introuvable');
    return view;
  }
}
