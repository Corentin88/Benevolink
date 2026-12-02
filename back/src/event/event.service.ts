import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { ManagedEventsQueryDto } from './dto/managed-events-query.dto';
import { PrismaService } from 'prisma/prisma.service';
import { DomainService } from 'src/domain/domain.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import {
  assignment_status,
  event_status,
  organization_status,
  reconfirmation_status,
  schedule_change_kind,
  schedule_change_scope,
  task_slot_status,
  task_status,
  user_apply_task_state,
  user_role,
  waitlist_offer_status,
  withdrawal_status,
} from 'prisma/generated/prisma/enums';
import { Prisma } from 'prisma/generated/prisma/client';
import { sanitizePractical, readPractical } from 'src/discovery/practical-info';
import {
  notifyFavoritesOfEventChange,
  notifyFollowersOfPublication,
} from 'src/discovery/discovery-notify';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import {
  ACTIVE_APPLICATION_STATES,
  ENGAGED_ASSIGNMENT_STATUSES,
  SEAT_HOLDING,
  TASK_INCLUDE,
  presentTask,
} from 'src/task/task-view';
import { dismissCancelledReplacementBonuses } from 'src/schedule/transaction';
import { notify } from 'src/notification/notify';
import { effectiveEventEnd, lastSlotEnds } from './effective-end';
import {
  ACTIVE_PUBLISHED_STATUSES,
  EDITABLE_EVENT_STATUSES,
  LISTED_EVENT_STATUSES,
  closeIssue,
  collectPublishIssues,
} from './event-rules';

/**
 * Champs de l'association masqués dans les réponses « événement » (identifiants internes,
 * données de modération).
 */
const ORGANIZATION_PUBLIC_OMIT = {
  address_id: true,
  id: true,
  description: true,
  suspension_reason: true,
  suspended_at: true,
  archived_at: true,
} as const;

/**
 * Filtre Prisma : seuls les événements d'associations actives sont exposés publiquement.
 * Les événements sans association (création admin) restent visibles. Encapsulé dans
 * `AND` pour ne pas écraser un éventuel `OR` de la requête qui l'intègre.
 */
const ACTIVE_ORGANIZATION = {
  AND: [
    {
      OR: [
        { organization_id: null },
        { organization: { status: organization_status.active } },
      ],
    },
  ],
} satisfies Prisma.eventWhereInput;

/** Événements listés publiquement : publiés ou en cours, association active (BL-EVT-04). */
const PUBLIC_LISTING = {
  status: { in: LISTED_EVENT_STATUSES },
  ...ACTIVE_ORGANIZATION,
} satisfies Prisma.eventWhereInput;

/** Données d'un événement renvoyées par l'API (listes et détail). */
const EVENT_INCLUDE = {
  task: TASK_INCLUDE,
  organization: { omit: ORGANIZATION_PUBLIC_OMIT },
  address: { omit: { created_at: true, updated_at: true } },
  media_association: {
    omit: { organization_id: true, created_at: true, updated_at: true },
  },
  event_domain: { omit: { event_id: true } },
} satisfies Prisma.eventInclude;

type EventTask = Parameters<typeof presentTask>[0] & {
  number_of_volunteer: number;
  _count: { task_assign: number };
};

/**
 * Ajoute les compteurs de bénévoles (inscrits / attendus), le nom de l'association et, pour
 * chaque créneau, les places restantes et la disponibilité.
 */
type ApplicationCounts = {
  toDecide: number;
  waitlisted: number;
  offered: number;
  withdrawalsToReview: number;
};
const emptyApplicationCounts = (): ApplicationCounts => ({
  toDecide: 0,
  waitlisted: 0,
  offered: 0,
  withdrawalsToReview: 0,
});

function withVolunteerCounts<
  E extends { task: EventTask[]; organization?: { name: string } | null },
>(event: E) {
  let numberOfVolunteer = 0;
  let maxVolunteer = 0;
  for (const task of event.task) {
    maxVolunteer += task.number_of_volunteer;
    numberOfVolunteer += task._count.task_assign;
  }
  const now = new Date();
  const { task: rawTasks, ...rest } = event;
  return {
    ...rest,
    task: (rawTasks as E['task'][number][]).map((task) =>
      presentTask(task, now),
    ),
    maxVolunteer,
    numberOfVolunteer,
    organization_name: event.organization?.name,
  };
}

function conflict(message: string, code: string, extra: object = {}) {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
    ...extra,
  });
}

@Injectable()
export class EventService {
  constructor(
    private prismaService: PrismaService,
    private domainService: DomainService,
    private categoryService: SkillCategoryService,
    private geocodingService: GeocodingService,
    private resourceAccess: ResourceAccessService,
    private karma: KarmaService,
    private badges: BadgeService,
    private reviews: ReviewService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Création et modification
  // ---------------------------------------------------------------------------------------------

  /** Création toujours en brouillon (BL-EVT-02) : jamais de publication implicite. */
  async create(createEventDto: CreateEventDto, user: AuthUser) {
    const {
      address,
      Domain,
      organization_id,
      StartDate,
      EndDate,
      timezone,
      name,
      description,
      practicalInfo,
    } = createEventDto;
    const practical = sanitizePractical(practicalInfo);

    // BL-EVT-01 : association gérée par l'utilisateur, et active (409 sinon)
    if (organization_id !== undefined && organization_id !== null) {
      await this.resourceAccess.assertCanManageOrganization(
        organization_id,
        user,
      );
      await this.resourceAccess.assertOrganizationActive(organization_id);
    } else if (!this.resourceAccess.isAdmin(user)) {
      throw new BadRequestException(
        "L'association de l'événement est obligatoire",
      );
    }

    this.assertDateOrder(StartDate ?? null, EndDate ?? null);
    const domains = await this.resolveDomains(Domain ?? []);
    const coords = await this.geocode(address);

    const created = await this.prismaService.event.create({
      data: {
        start: StartDate,
        end: EndDate,
        status: event_status.draft,
        timezone: timezone ?? undefined,
        // Lot 7a : créateur = organisateur principal, salon unique créé avec l'événement
        principal_organizer_id: user.userId,
        chat_room: { create: {} },
        organization: organization_id
          ? { connect: { id: organization_id } }
          : undefined,
        name,
        description,
        practical_info: practical ?? undefined,
        address: {
          create: {
            num: address.num,
            street: address.street,
            city: address.city,
            postal_code: address.postal_code,
            country: address.country,
            ...coords,
          },
        },
        event_domain: {
          create: domains.map((domain) => ({ domain_name: domain })),
        },
        status_history: {
          create: {
            to_status: event_status.draft,
            user_id: user.userId,
            reason: 'Création du brouillon',
          },
        },
      },
      select: { id: true },
    });
    return this.findOne(created.id, user);
  }

  /**
   * Modification (BL-EVT-03). Brouillon : tout est modifiable. Publié : informations générales
   * corrigeables ; les dates de l'événement peuvent changer tant que les créneaux restent
   * valides (aucun créneau n'est déplacé : modification mineure, historisée). Déplacer des
   * créneaux occupés passe par le report (`POST /event/:id/reschedule`, reconfirmations).
   * En cours : dates figées. Terminé ou annulé : lecture seule. L'événement publié doit rester
   * publiable.
   */
  async update(id: number, updateEventDto: UpdateEventDto, user: AuthUser) {
    const {
      address,
      Domain,
      organization_id,
      StartDate,
      EndDate,
      timezone,
      name,
      description,
      practicalInfo,
    } = updateEventDto;
    const practical =
      practicalInfo !== undefined
        ? sanitizePractical(practicalInfo)
        : undefined;

    await this.resourceAccess.assertCanManageEvent(id, user);
    const select = {
      status: true,
      start: true,
      end: true,
      timezone: true,
      organization_id: true,
      address_id: true,
      address: {
        select: { city: true, street: true, num: true, postal_code: true },
      },
    } satisfies Prisma.eventSelect;
    type Current = Prisma.eventGetPayload<{ select: typeof select }>;
    /** Contrôles d'état : avant la transaction (refus rapide), puis REJOUÉS sous verrou. */
    const inspect = (current: Current) => {
      if (!EDITABLE_EVENT_STATUSES.includes(current.status)) {
        throw conflict(
          current.status === event_status.cancelled
            ? 'Un événement annulé ne peut plus être modifié.'
            : 'Un événement clôturé ne peut plus être modifié.',
          'EVENT_LOCKED',
        );
      }
      const isDraft = current.status === event_status.draft;
      if (
        !isDraft &&
        organization_id !== undefined &&
        organization_id !== null &&
        organization_id !== current.organization_id
      )
        throw conflict(
          "L'association d'un événement publié ne peut pas être changée.",
          'EVENT_ORGANIZATION_LOCKED',
        );
      const start = StartDate ?? current.start;
      const end = EndDate ?? current.end;
      this.assertDateOrder(start, end);
      const datesChanged =
        (StartDate !== undefined &&
          StartDate.getTime() !== current.start?.getTime()) ||
        (EndDate !== undefined && EndDate.getTime() !== current.end?.getTime());
      if (!isDraft) {
        if (timezone !== undefined && timezone !== current.timezone)
          throw conflict(
            "Le fuseau horaire d'un événement publié ne peut pas être changé.",
            'EVENT_TIMEZONE_LOCKED',
          );
        if (datesChanged) {
          if (current.status === event_status.in_progress)
            throw conflict(
              "Les dates d'un événement en cours ne peuvent plus être modifiées.",
              'EVENT_DATES_LOCKED',
            );
          if (start && start.getTime() <= Date.now())
            throw new BadRequestException(
              "Le début d'un événement publié doit rester dans le futur.",
            );
        }
      }
      return { isDraft, start, end, datesChanged };
    };
    const before = await this.prismaService.event.findUniqueOrThrow({
      where: { id },
      select,
    });
    inspect(before);

    if (
      organization_id !== undefined &&
      organization_id !== null &&
      organization_id !== before.organization_id
    ) {
      await this.resourceAccess.assertCanManageOrganization(
        organization_id,
        user,
      );
      await this.resourceAccess.assertOrganizationActive(organization_id);
    }

    const domains =
      Domain !== undefined ? await this.resolveDomains(Domain) : undefined;

    // Géocodage (service externe) HORS transaction : aucun verrou tenu pendant l'appel
    const coords = address ? await this.geocode(address) : null;

    await this.prismaService.$transaction(async (tx) => {
      // C2 : verrou exclusif de l'événement (ordre événement → tâches, comme le report, la
      // transition et la clôture automatique), état relu et contrôles rejoués
      await tx.$queryRaw`SELECT id FROM event WHERE id = ${id} FOR UPDATE`;
      const current = await tx.event.findUniqueOrThrow({
        where: { id },
        select,
      });
      const { isDraft, start, end, datesChanged } = inspect(current);
      await tx.event.update({
        where: { id },
        data: {
          start: StartDate,
          end: EndDate,
          timezone,
          name,
          description,
          practical_info:
            practical === undefined ? undefined : (practical ?? Prisma.DbNull),
          organization:
            organization_id && organization_id !== current.organization_id
              ? { connect: { id: organization_id } }
              : undefined,
          address:
            address && coords
              ? {
                  update: {
                    num: address.num ?? null,
                    street: address.street ?? null,
                    city: address.city,
                    postal_code: address.postal_code,
                    country: address.country,
                    ...coords,
                  },
                }
              : undefined,
          event_domain: domains
            ? {
                deleteMany: {},
                create: domains.map((domain) => ({ domain_name: domain })),
              }
            : undefined,
        },
      });

      if (!isDraft && datesChanged)
        await tx.schedule_change.create({
          data: {
            event_id: id,
            scope: schedule_change_scope.event,
            kind: schedule_change_kind.dates,
            old_start: current.start,
            old_end: current.end,
            new_start: start,
            new_end: end,
            reason: 'Dates de l’événement modifiées (créneaux inchangés)',
            user_id: user.userId,
          },
        });

      // Un événement publié ne doit jamais devenir incomplet (annulation de la transaction)
      if (!isDraft) {
        const after = await tx.event.findUniqueOrThrow({
          where: { id },
          select: this.publishableSelect(),
        });
        const issues = collectPublishIssues(after, new Date(), {
          requireFuture: false,
        });
        if (issues.length > 0) throw this.notPublishable(issues);
      }

      // Lot 8 (6.8) : modification importante (dates, lieu) → comptes l'ayant en favori
      const placeChanged =
        !!address &&
        (address.city !== current.address?.city ||
          (address.street ?? null) !== (current.address?.street ?? null) ||
          (address.num ?? null) !== (current.address?.num ?? null) ||
          address.postal_code !== current.address?.postal_code);
      if (!isDraft && (datesChanged || placeChanged))
        await notifyFavoritesOfEventChange(
          tx,
          id,
          'changed',
          datesChanged && placeChanged
            ? 'Les dates et le lieu ont changé.'
            : datesChanged
              ? 'Les dates ont changé.'
              : 'Le lieu a changé.',
          user.userId,
        );
    });

    return this.findOne(id, user);
  }

  // ---------------------------------------------------------------------------------------------
  // Transitions de statut
  // ---------------------------------------------------------------------------------------------

  /** Publication manuelle d'un brouillon complet (BL-EVT-02). */
  async publish(id: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(id, user);
    const event = await this.prismaService.event.findUniqueOrThrow({
      where: { id },
      select: {
        ...this.publishableSelect(),
        status: true,
        organization_id: true,
      },
    });
    if (event.status !== event_status.draft)
      throw conflict('Cet événement est déjà publié.', 'EVENT_NOT_DRAFT');
    // Pas de nouvelle publication pour une association archivée ou suspendue (409)
    if (event.organization_id !== null)
      await this.resourceAccess.assertOrganizationActive(event.organization_id);
    if (!this.resourceAccess.isAdmin(user))
      await this.resourceAccess.assertEmailVerified(user);

    const now = new Date();
    const issues = collectPublishIssues(event, now, { requireCategory: true });
    if (issues.length > 0) throw this.notPublishable(issues);

    await this.transition(id, [event_status.draft], event_status.published, {
      user,
      data: { published_at: now },
      reason: 'Publication',
      conflictMessage: 'Cet événement est déjà publié.',
      // Lot 8 (6.8) : abonnés de l'association prévenus (préférence facultative)
      after: (tx) => notifyFollowersOfPublication(tx, id, user.userId),
    });
    return this.findOne(id, user);
  }

  /**
   * Annulation (BL-EVT-04) : motif obligatoire, arrêt des candidatures, candidatures actives,
   * affectations à venir et reconfirmations en attente passées `cancelled` (lignes et motif
   * conservés), tâches `canceled`, bénévoles informés. Les missions déjà réalisées
   * (completed / no_show) ne sont jamais modifiées.
   */
  async cancel(id: number, reason: string, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(id, user);
    const event = await this.prismaService.event.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    });
    if (event.status === event_status.draft)
      throw conflict(
        "Un brouillon n'est pas annulé : supprimez-le s'il n'est plus utile.",
        'EVENT_IS_DRAFT',
      );
    if (!ACTIVE_PUBLISHED_STATUSES.includes(event.status))
      throw conflict(
        event.status === event_status.cancelled
          ? 'Cet événement est déjà annulé.'
          : 'Un événement clôturé ne peut pas être annulé.',
        'EVENT_NOT_CANCELLABLE',
      );

    const result = await this.transition(
      id,
      ACTIVE_PUBLISHED_STATUSES,
      event_status.cancelled,
      {
        user,
        data: { cancelled_at: new Date(), cancellation_reason: reason },
        reason,
        conflictMessage: "Le statut de l'événement a changé entre-temps.",
        after: async (tx) => {
          // C2 : toutes les tâches verrouillées (ordre des id, comme le report et l'exclusion)
          // AVANT les lectures : candidatures, décisions et pointages en cours (verrou partagé
          // de la tâche) sont validés d'abord, puis vus et annulés ici avec leurs avis
          await tx.$queryRaw`SELECT id FROM task WHERE event_id = ${id} ORDER BY id FOR UPDATE`;
          await tx.task.updateMany({
            where: { event_id: id, status: task_status.in_progress },
            data: { status: task_status.canceled },
          });
          const cancelledAt = new Date();
          // Créneaux terminés : leur statut reste (missions réalisées, validées au lot présence)
          await tx.task_slot.updateMany({
            where: {
              task: { event_id: id },
              status: { not: task_slot_status.cancelled },
              end: { gt: cancelledAt },
            },
            data: { status: task_slot_status.cancelled },
          });
          const engaged = await tx.task_assign.findMany({
            where: {
              task: { event_id: id },
              status: { in: ENGAGED_ASSIGNMENT_STATUSES },
              // Créneaux terminés : mission réalisée, validée au lot présence
              OR: [{ slot_id: null }, { slot: { end: { gt: cancelledAt } } }],
            },
            select: { user_id: true, slot_id: true },
          });
          const pendingApplicants = await tx.user_apply_task.findMany({
            where: {
              task: { event_id: id },
              state: { in: ACTIVE_APPLICATION_STATES },
            },
            select: { user_id: true, slot_id: true },
          });
          const applications = await tx.user_apply_task.updateMany({
            where: {
              task: { event_id: id },
              state: { in: ACTIVE_APPLICATION_STATES },
            },
            data: {
              state: user_apply_task_state.cancelled,
              active_slot_id: null,
            },
          });
          // Places proposées à la liste d'attente : propositions closes
          await tx.waitlist_offer.updateMany({
            where: { slot: { task: { event_id: id } }, status: 'pending' },
            data: { status: 'cancelled', responded_at: cancelledAt },
          });
          const assignments = await tx.task_assign.updateMany({
            where: {
              task: { event_id: id },
              status: { in: ENGAGED_ASSIGNMENT_STATUSES },
              // Créneaux terminés : mission réalisée, validée au lot présence
              OR: [{ slot_id: null }, { slot: { end: { gt: cancelledAt } } }],
            },
            data: {
              status: assignment_status.cancelled,
              active_slot_id: null,
              cancelled_at: cancelledAt,
              cancel_reason: `Événement annulé : ${reason}`.slice(0, 255),
            },
          });
          await dismissCancelledReplacementBonuses(
            tx,
            { task: { event_id: id } },
            cancelledAt,
            `Événement annulé : ${reason}`,
          );
          const reconfirmations = await tx.assignment_reconfirmation.updateMany(
            {
              where: {
                slot: { task: { event_id: id } },
                status: reconfirmation_status.pending,
              },
              data: { status: reconfirmation_status.cancelled },
            },
          );
          const toNotify = new Set<number>();
          for (const e of [...engaged, ...pendingApplicants])
            if (e.slot_id !== null) toNotify.add(e.user_id);
          // Un avis par bénévole concerné (missions et candidatures en cours annulées)
          const label = await tx.event.findUniqueOrThrow({
            where: { id },
            select: { name: true },
          });
          await notify(
            tx,
            [...toNotify].map((userId) => ({
              userId,
              kind: 'event_cancelled' as const,
              title: 'Événement annulé',
              body: `« ${label.name ?? 'Événement'} » a été annulé : vos missions et candidatures à venir sont annulées.`,
              link: '/mes-candidatures',
              resourceType: 'event',
              resourceId: id,
              eventId: id,
              dedupeKey: `event:${id}:cancelled`,
              emailDetails: [`Motif : ${reason}`],
            })),
            user.userId,
          );
          // Lot 8 (6.8) : comptes ayant l'événement en favori (hors bénévoles déjà prévenus)
          await notifyFavoritesOfEventChange(
            tx,
            id,
            'cancelled',
            `« ${label.name ?? 'Événement'} » a été annulé.`,
            user.userId,
            toNotify,
          );
          return {
            cancelledApplications: applications.count,
            cancelledAssignments: assignments.count,
            cancelledReconfirmations: reconfirmations.count,
          };
        },
      },
    );
    return { ...(await this.findOne(id, user)), ...result };
  }

  /** Clôture manuelle (BL-EVT-05) : uniquement après l'heure de fin prévue, une seule fois. */
  async close(id: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(id, user);
    const event = await this.prismaService.event.findUniqueOrThrow({
      where: { id },
      select: { status: true, end: true },
    });
    const now = new Date();
    // Lot 7a : fin effective (dernière mission non annulée comprise)
    const closable = async (
      db: Prisma.TransactionClient | PrismaService,
      status: event_status,
      end: Date | null,
    ) => {
      const last = (await lastSlotEnds(db, [id])).get(id);
      const issue = closeIssue(
        status,
        effectiveEventEnd(end, last ?? null),
        now,
      );
      if (issue) throw conflict(issue, 'EVENT_NOT_CLOSABLE');
    };
    await closable(this.prismaService, event.status, event.end);

    await this.transition(id, ACTIVE_PUBLISHED_STATUSES, event_status.end, {
      user,
      data: { closed_at: now },
      reason: 'Clôture manuelle',
      conflictMessage: 'Cet événement est déjà clôturé.',
      // C2 : fin effective relue sous verrou (créneau ajouté ou reporté entre-temps)
      guard: async (tx) => {
        const locked = await tx.event.findUniqueOrThrow({
          where: { id },
          select: { status: true, end: true },
        });
        await closable(tx, locked.status, locked.end);
      },
    });
    // Lot 6a : récompense associative évaluée après la clôture validée
    await this.karma.processOrganizationSyncSafely(id);
    // Lot 6b : badges de l'association et des participants
    await this.badges.processEventSyncSafely(id);
    // Lot 6c : fenêtres d'évaluation des participants validés
    await this.reviews.openForEventSafely(id);
    return this.findOne(id, user);
  }

  /**
   * Suppression d'un brouillon jamais publié et sans aucune inscription. Un événement publié
   * s'annule (historique conservé) : il n'est jamais supprimé.
   */
  async remove(id: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(id, user);
    const event = await this.prismaService.event.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        address_id: true,
        _count: { select: { status_history: true } },
        task: {
          select: {
            id: true,
            _count: {
              select: {
                task_assign: true,
                user_apply_task: true,
                feedback_organization: true,
                task_tracking: true,
              },
            },
          },
        },
      },
    });
    if (event.status !== event_status.draft)
      throw conflict(
        'Seul un brouillon peut être supprimé : annulez un événement publié.',
        'EVENT_NOT_DRAFT',
      );
    const used = event.task.some((t) =>
      Object.values(t._count).some((count) => count > 0),
    );
    if (used)
      throw conflict(
        'Ce brouillon a des inscriptions enregistrées : il ne peut pas être supprimé.',
        'EVENT_HAS_HISTORY',
      );

    const taskIds = event.task.map((t) => t.id);
    await this.prismaService.$transaction(async (tx) => {
      // Garde : le brouillon n'a pas été publié entre-temps
      const stillDraft = await tx.event.count({
        where: { id, status: event_status.draft },
      });
      if (stillDraft === 0)
        throw conflict('Cet événement vient d’être publié.', 'EVENT_NOT_DRAFT');
      await tx.task_skill_category.deleteMany({
        where: { task_id: { in: taskIds } },
      });
      await tx.task_slot.deleteMany({ where: { task_id: { in: taskIds } } });
      await tx.task.deleteMany({ where: { event_id: id } });
      await tx.event_domain.deleteMany({ where: { event_id: id } });
      await tx.media_association.deleteMany({ where: { event_id: id } });
      await tx.event.delete({ where: { id } }); // historique supprimé en cascade
      const addressInUse =
        (await tx.event.count({ where: { address_id: event.address_id } })) +
        (await tx.organization.count({
          where: { address_id: event.address_id },
        })) +
        (await tx.profil.count({ where: { address_id: event.address_id } }));
      if (addressInUse === 0)
        await tx.address.delete({ where: { id: event.address_id } });
    });
    return { id, deleted: true };
  }

  // ---------------------------------------------------------------------------------------------
  // Lectures
  // ---------------------------------------------------------------------------------------------

  async findAll(page: number = 1) {
    const limit = 20;
    const [events, total] = await Promise.all([
      this.prismaService.event.findMany({
        where: PUBLIC_LISTING,
        include: EVENT_INCLUDE,
        orderBy: { start: 'asc' },
        skip: (Math.max(page, 1) - 1) * limit,
        take: limit,
      }),
      this.prismaService.event.count({ where: PUBLIC_LISTING }),
    ]);
    return {
      Event: events.map(withVolunteerCounts),
      totalPages: Math.ceil(total / limit),
    };
  }

  async findAllForMap() {
    const events = await this.prismaService.event.findMany({
      where: {
        ...PUBLIC_LISTING,
        address: { latitude: { not: null }, longitude: { not: null } },
      },
      include: {
        ...EVENT_INCLUDE,
        media_association: {
          ...EVENT_INCLUDE.media_association,
          take: 1, // une seule image suffit pour la card
        },
      },
    });
    return events.map(withVolunteerCounts);
  }

  /** Événements à venir des associations gérées (accueil), brouillons compris. */
  async findEventOrganizator(user: AuthUser) {
    const events = await this.prismaService.event.findMany({
      where: {
        organization: ResourceAccessService.managedOrganizationsWhere(
          user.userId,
        ),
        status: { in: [event_status.draft, ...LISTED_EVENT_STATUSES] },
        start: { gte: new Date() },
      },
      include: EVENT_INCLUDE,
      orderBy: { start: 'asc' },
      take: 10,
    });
    return events.map(withVolunteerCounts);
  }

  /** Missions à venir du bénévole ; un événement annulé reste affiché pour l'informer. */
  async findEventVolunteer(user: AuthUser) {
    const events = await this.prismaService.event.findMany({
      where: {
        task: {
          some: {
            task_assign: { some: { user_id: user.userId, ...SEAT_HOLDING } },
          },
        },
        start: { gte: new Date() },
        status: { in: [...LISTED_EVENT_STATUSES, event_status.cancelled] },
      },
      include: EVENT_INCLUDE,
      orderBy: { start: 'asc' },
      take: 10,
    });
    return events.map(withVolunteerCounts);
  }

  async findHomePage(role: user_role | 'guest', user: AuthUser | undefined) {
    const now = new Date();
    const in15Days = new Date(now);
    in15Days.setDate(now.getDate() + 15);
    const in60Days = new Date(now);
    in60Days.setDate(now.getDate() + 60);

    const [upcoming, soon] = await Promise.all([
      this.prismaService.event.findMany({
        where: { ...PUBLIC_LISTING, start: { gte: now, lte: in15Days } },
        include: EVENT_INCLUDE,
        orderBy: { start: 'asc' },
        take: 10,
      }),
      this.prismaService.event.findMany({
        where: { ...PUBLIC_LISTING, start: { gte: now, lte: in60Days } },
        include: EVENT_INCLUDE,
        orderBy: { start: 'asc' },
        take: 10,
      }),
    ]);

    // Événements en manque de bénévoles : taux de remplissage moyen < 20 %
    const EventNeed = soon
      .filter((event) => {
        if (event.task.length === 0) return false;
        const totalRate = event.task.reduce(
          (sum, task) =>
            sum +
            (task.number_of_volunteer === 0
              ? 1
              : task._count.task_assign / task.number_of_volunteer),
          0,
        );
        return totalRate / event.task.length < 0.2;
      })
      .map(withVolunteerCounts);
    const EventUpcoming = upcoming.map(withVolunteerCounts);
    const { Event } = await this.findAll(1);

    // Compte connecté : activités cumulées (BL-IDENT-01) — missions du bénévole et, s'il gère
    // des associations, leurs événements à venir.
    if (role !== 'guest' && user) {
      const [YourEvent, YourOrganizedEvent] = await Promise.all([
        this.findEventVolunteer(user),
        this.findEventOrganizator(user),
      ]);
      return {
        EventUpcoming,
        EventNeed,
        Event,
        YourEvent,
        YourOrganizedEvent,
        page: 1,
      };
    }
    return { EventUpcoming, EventNeed, Event, page: 1 };
  }

  /**
   * Événements des associations possédées ou gérées, tous statuts (page « Mes événements »),
   * avec le décompte par statut et la liste des associations pour les filtres.
   */
  async findManaged(user: AuthUser, query: ManagedEventsQueryDto) {
    const managed = ResourceAccessService.managedOrganizationsWhere(
      user.userId,
    );
    // Lot 7f : événements délégués (co-organisateur, principal délégué) inclus, sans les autres
    // événements de leur association
    const baseWhere: Prisma.eventWhereInput = {
      OR: [
        { organization: managed },
        ResourceAccessService.delegatedEventsWhere(user.userId),
      ],
      ...(query.organizationId
        ? { organization_id: query.organizationId }
        : {}),
    };
    const [events, grouped, organizations] = await Promise.all([
      this.prismaService.event.findMany({
        where: {
          ...baseWhere,
          ...(query.status ? { status: query.status } : {}),
        },
        include: {
          ...EVENT_INCLUDE,
          organization: { select: { id: true, name: true, status: true } },
          media_association: {
            ...EVENT_INCLUDE.media_association,
            take: 1,
          },
        },
        orderBy: [{ start: 'asc' }, { id: 'asc' }],
        take: 200,
      }),
      this.prismaService.event.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { _all: true },
      }),
      this.prismaService.organization.findMany({
        where: {
          OR: [
            managed,
            {
              event: {
                some: ResourceAccessService.delegatedEventsWhere(user.userId),
              },
            },
          ],
        },
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    const memberOrgs = new Set(
      (
        await this.prismaService.organization.findMany({
          where: managed,
          select: { id: true },
        })
      ).map((o) => o.id),
    );

    const counts = Object.fromEntries(
      Object.values(event_status).map((status) => [status, 0]),
    ) as Record<event_status, number>;
    for (const row of grouped) counts[row.status] = row._count._all;

    const pending = await this.managedPendingCounts(events.map((e) => e.id));
    return {
      events: events.map((e) => ({
        ...withVolunteerCounts(e),
        applicationCounts: pending.get(e.id) ?? emptyApplicationCounts(),
        // Membre de l'association (gestion complète) ou délégué de cet événement seulement
        access:
          e.organization_id !== null && memberOrgs.has(e.organization_id)
            ? 'member'
            : 'delegate',
      })),
      counts,
      organizations,
    };
  }

  /**
   * Compteurs « à traiter » par événement géré (lot 4e), en 3 requêtes groupées (jamais une par
   * carte). Seuls les créneaux encore éligibles (non annulés, non terminés) comptent :
   *  - toDecide : candidatures en attente de décision ;
   *  - waitlisted : en liste d'attente, sans proposition en cours ;
   *  - offered : propositions envoyées, non expirées, sans réponse ;
   *  - withdrawalsToReview : désistements tardifs à examiner (tous créneaux).
   */
  private async managedPendingCounts(eventIds: number[]) {
    const result = new Map<number, ApplicationCounts>();
    if (eventIds.length === 0) return result;
    const now = new Date();
    const liveSlot = {
      status: { not: task_slot_status.cancelled },
      end: { gt: now },
      task: { event_id: { in: eventIds } },
    } satisfies Prisma.task_slotWhereInput;
    const eventOf = {
      slot: { select: { task: { select: { event_id: true } } } },
    };
    const [applications, offers, withdrawals] = await Promise.all([
      this.prismaService.user_apply_task.findMany({
        where: {
          slot: liveSlot,
          OR: [
            { state: user_apply_task_state.in_progress },
            {
              state: user_apply_task_state.waitlisted,
              offers: {
                none: {
                  status: waitlist_offer_status.pending,
                  expires_at: { gt: now },
                },
              },
            },
          ],
        },
        select: { state: true, ...eventOf },
      }),
      this.prismaService.waitlist_offer.findMany({
        where: {
          status: waitlist_offer_status.pending,
          expires_at: { gt: now },
          slot: liveSlot,
        },
        select: eventOf,
      }),
      this.prismaService.assignment_withdrawal.findMany({
        where: {
          status: withdrawal_status.pending_review,
          slot: { task: { event_id: { in: eventIds } } },
        },
        select: eventOf,
      }),
    ]);
    const bump = (
      row: { slot: { task: { event_id: number } } | null },
      key: keyof ApplicationCounts,
    ) => {
      const id = row.slot?.task.event_id;
      if (id === undefined) return;
      const c = result.get(id) ?? emptyApplicationCounts();
      c[key]++;
      result.set(id, c);
    };
    for (const a of applications)
      bump(
        a,
        a.state === user_apply_task_state.in_progress
          ? 'toDecide'
          : 'waitlisted',
      );
    for (const o of offers) bump(o, 'offered');
    for (const w of withdrawals) bump(w, 'withdrawalsToReview');
    return result;
  }

  async findOne(id: number, user?: AuthUser) {
    const event = await this.prismaService.event.findUnique({
      where: { id },
      include: {
        ...EVENT_INCLUDE,
        organization: {
          omit: ORGANIZATION_PUBLIC_OMIT,
          // Ligne gestionnaire de l'utilisateur courant uniquement (contrôle de visibilité)
          include: {
            organization_manager: {
              where: { user_id: user?.userId ?? -1 },
              select: { user_id: true },
            },
          },
        },
      },
    });
    // Brouillon ou association non active non autorisés : même réponse qu'un événement inexistant
    if (!event || !this.resourceAccess.canViewEvent(event, user)) {
      throw new NotFoundException('Event not found');
    }
    const canManage = this.resourceAccess.canManage(event.organization, user);
    const { organization: organizationWithAccess, ...eventData } = event;
    // Lignes gestionnaires retirées de la réponse (contrôle d'accès uniquement)
    let organization: Omit<
      NonNullable<typeof organizationWithAccess>,
      'organization_manager'
    > | null = null;
    if (organizationWithAccess) {
      const { organization_manager: _managerRows, ...organizationData } =
        organizationWithAccess;
      organization = organizationData;
    }

    // Données internes réservées à l'équipe : historique et contrôle de publication
    const management = canManage
      ? {
          status_history:
            await this.prismaService.event_status_history.findMany({
              where: { event_id: id },
              select: {
                from_status: true,
                to_status: true,
                reason: true,
                created_at: true,
                user_id: true,
              },
              orderBy: { id: 'desc' },
              take: 20,
            }),
          publishIssues:
            event.status === event_status.draft
              ? collectPublishIssues(event, new Date())
              : [],
          activeParticipants: await this.countActiveParticipants(id),
          pendingReconfirmations:
            await this.prismaService.assignment_reconfirmation.count({
              where: {
                slot: { task: { event_id: id } },
                status: reconfirmation_status.pending,
              },
            }),
        }
      : {};

    // Lot 8 : galerie publique (photos analysées seulement) et informations pratiques
    const media = await this.prismaService.event_media.findMany({
      where: { event_id: id, status: 'available' },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        alt: true,
        width: true,
        height: true,
        variants: true,
      },
    });
    const { practical_info: practicalRaw, ...eventFields } = eventData;
    return {
      ...withVolunteerCounts({
        ...eventFields,
        organization,
      }),
      practicalInfo: readPractical(practicalRaw),
      media,
      canManage,
      // Lot 7f : capacités événementielles du compte (navigation ; l'API revérifie chaque action)
      capabilities: await this.resourceAccess.eventCapabilitiesFor(id, user),
      ...management,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

  private publishableSelect() {
    return {
      name: true,
      description: true,
      start: true,
      end: true,
      address: {
        select: { city: true, postal_code: true, country: true, street: true },
      },
      task: {
        select: {
          name: true,
          type: true,
          slots: {
            select: { start: true, end: true, capacity: true, status: true },
          },
          _count: { select: { task_skill_category: true } },
        },
      },
    } as const;
  }

  private notPublishable(issues: string[]) {
    return new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: `Publication impossible : ${issues.join(' ')}`,
      code: 'EVENT_NOT_PUBLISHABLE',
      issues,
    });
  }

  /**
   * Transition de statut gardée (mise à jour conditionnelle sur le statut attendu : une action
   * concurrente produit un 409, jamais une double transition) et historisée.
   */
  private async transition<T = void>(
    id: number,
    from: event_status[],
    to: event_status,
    options: {
      user: AuthUser;
      data?: Prisma.eventUpdateManyMutationInput;
      reason: string;
      conflictMessage: string;
      /** Contrôle rejoué SOUS verrou de l'événement, avant la transition (C2). */
      guard?: (tx: Prisma.TransactionClient) => Promise<void>;
      after?: (tx: Prisma.TransactionClient) => Promise<T>;
    },
  ): Promise<T | undefined> {
    return this.prismaService.$transaction(async (tx) => {
      // C2 : verrou exclusif de l'événement EN TÊTE (avant tout verrou de tâche), puis statut
      // relu : la transition et ses effets voient le dernier état validé
      await tx.$queryRaw`SELECT id FROM event WHERE id = ${id} FOR UPDATE`;
      const current = await tx.event.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      if (options.guard) await options.guard(tx);
      const { count } = await tx.event.updateMany({
        where: { id, status: { in: from } },
        data: { ...options.data, status: to },
      });
      if (count === 0)
        throw conflict(options.conflictMessage, 'EVENT_STATUS_CHANGED');
      await tx.event_status_history.create({
        data: {
          event_id: id,
          from_status: current.status,
          to_status: to,
          reason: options.reason,
          user_id: options.user.userId,
        },
      });
      // Lot 6a : karma associatif à réévaluer (clôture, annulation…), validé avec la transition
      await this.karma.requestOrganizationSync(tx, id);
      return options.after ? options.after(tx) : undefined;
    });
  }

  /** Bénévoles affectés (places occupées) et candidatures actives sur l'événement. */
  private async countActiveParticipants(eventId: number) {
    const [assigned, applications] = await Promise.all([
      this.prismaService.task_assign.count({
        where: {
          task: { event_id: eventId },
          status: { in: ENGAGED_ASSIGNMENT_STATUSES },
        },
      }),
      this.prismaService.user_apply_task.count({
        where: {
          task: { event_id: eventId },
          state: { in: ACTIVE_APPLICATION_STATES },
        },
      }),
    ]);
    return assigned + applications;
  }

  private assertDateOrder(start: Date | null, end: Date | null) {
    if (start && end && end.getTime() <= start.getTime())
      throw new BadRequestException(
        'La fin de l’événement doit être postérieure à son début.',
      );
  }

  /** Domaines existants ; « Autre » par défaut si aucun n'est choisi. */
  private async resolveDomains(domains: string[]) {
    const list = domains.length > 0 ? [...new Set(domains)] : ['Autre'];
    for (const domain of list) {
      await this.domainService.findOne(domain); // NotFoundException si le domaine n'existe pas
    }
    return list;
  }

  private async geocode(address: {
    num?: string;
    street?: string;
    city: string;
    postal_code: string;
    country: string;
  }) {
    if (!address.city || !address.postal_code || !address.country)
      throw new BadRequestException('Adresse incomplète');
    const coords = await this.geocodingService.geocodeAddress({
      num: address.num,
      street: address.street,
      city: address.city,
      postal_code: address.postal_code,
      country: address.country,
    });
    return { latitude: coords.latitude, longitude: coords.longitude };
  }
}
