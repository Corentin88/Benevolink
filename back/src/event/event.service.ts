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
  event_status,
  organization_status,
  task_status,
  user_apply_task_state,
  user_role,
} from 'prisma/generated/prisma/enums';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { CreateTaskDto } from 'src/task/dto/create-task.dto';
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

/** Candidatures encore actives (ni refusées ni annulées). */
const ACTIVE_APPLICATION_STATES: user_apply_task_state[] = [
  user_apply_task_state.accept,
  user_apply_task_state.in_progress,
];

const TASK_INCLUDE = {
  include: { _count: { select: { task_assign: true } } },
  omit: { event_id: true, created_at: true, updated_at: true },
} as const;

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

type EventWithTasks = {
  task: { number_of_volunteer: number; _count: { task_assign: number } }[];
  organization?: { name: string } | null;
};

/** Ajoute les compteurs de bénévoles (inscrits / attendus) et le nom de l'association. */
function withVolunteerCounts<T extends EventWithTasks>(event: T) {
  let numberOfVolunteer = 0;
  let maxVolunteer = 0;
  for (const task of event.task) {
    maxVolunteer += task.number_of_volunteer;
    numberOfVolunteer += task._count.task_assign;
  }
  return {
    ...event,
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
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Création et modification
  // ---------------------------------------------------------------------------------------------

  /** Création toujours en brouillon (BL-EVT-02) : jamais de publication implicite. */
  async create(createEventDto: CreateEventDto, user: AuthUser) {
    const {
      address,
      Domain,
      Images,
      Tasks,
      organization_id,
      StartDate,
      EndDate,
      timezone,
      name,
      description,
    } = createEventDto;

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
    const tasks = await this.buildTaskCreates(Tasks ?? []);
    const coords = await this.geocode(address);

    const created = await this.prismaService.event.create({
      data: {
        start: StartDate,
        end: EndDate,
        status: event_status.draft,
        timezone: timezone ?? undefined,
        organization: organization_id
          ? { connect: { id: organization_id } }
          : undefined,
        name,
        description,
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
        task: { create: tasks },
        // Seuls title et url sont écrits : un organization_id/event_id transmis ne doit pas
        // rattacher le média à une autre association
        media_association: {
          create: (Images ?? []).map(({ title, url }) => ({ title, url })),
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
   * corrigeables ; changement de dates refusé si des bénévoles sont inscrits (la proposition
   * de modification avec reconfirmation relève du jalon cycle de vie). En cours : dates figées.
   * Terminé ou annulé : lecture seule. L'événement publié doit rester publiable.
   */
  async update(id: number, updateEventDto: UpdateEventDto, user: AuthUser) {
    const {
      address,
      Domain,
      Images,
      Tasks,
      organization_id,
      StartDate,
      EndDate,
      timezone,
      name,
      description,
    } = updateEventDto;

    await this.resourceAccess.assertCanManageEvent(id, user);
    const current = await this.prismaService.event.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        start: true,
        end: true,
        timezone: true,
        organization_id: true,
        address_id: true,
      },
    });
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
      organization_id !== undefined &&
      organization_id !== null &&
      organization_id !== current.organization_id
    ) {
      if (!isDraft)
        throw conflict(
          "L'association d'un événement publié ne peut pas être changée.",
          'EVENT_ORGANIZATION_LOCKED',
        );
      await this.resourceAccess.assertCanManageOrganization(
        organization_id,
        user,
      );
      await this.resourceAccess.assertOrganizationActive(organization_id);
    }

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
        const participants = await this.countActiveParticipants(id);
        if (participants > 0)
          throw conflict(
            'Des bénévoles sont déjà inscrits : un changement de dates nécessite leur reconfirmation individuelle.',
            'RECONFIRMATION_REQUIRED',
            { participants },
          );
        if (start && start.getTime() <= Date.now())
          throw new BadRequestException(
            "Le début d'un événement publié doit rester dans le futur.",
          );
      }
    }

    const domains =
      Domain !== undefined ? await this.resolveDomains(Domain) : undefined;

    // Tâches : création des nouvelles, suppression des absentes (jamais si des bénévoles y
    // sont inscrits ou candidats). La gestion fine des tâches et créneaux relève du jalon 3b.
    let taskCreates: Prisma.taskCreateWithoutEventInput[] = [];
    let taskIdsToDelete: number[] = [];
    if (Tasks !== undefined) {
      const existing = await this.prismaService.task.findMany({
        where: { event_id: id },
        select: {
          id: true,
          name: true,
          _count: {
            select: {
              task_assign: true,
              user_apply_task: {
                where: { state: { in: ACTIVE_APPLICATION_STATES } },
              },
            },
          },
        },
      });
      const keptIds = new Set(
        Tasks.filter((t) => t.id !== undefined).map((t) => t.id),
      );
      const toDelete = existing.filter((t) => !keptIds.has(t.id));
      const blocked = toDelete.find(
        (t) => t._count.task_assign > 0 || t._count.user_apply_task > 0,
      );
      if (blocked)
        throw conflict(
          `La tâche « ${blocked.name} » a des bénévoles inscrits ou candidats : elle ne peut pas être supprimée.`,
          'TASK_HAS_VOLUNTEERS',
        );
      taskIdsToDelete = toDelete.map((t) => t.id);
      taskCreates = await this.buildTaskCreates(
        Tasks.filter((t) => t.id === undefined).map((task) => {
          const { id: _id, _count, task_assign, ...rest } = task;
          return rest as CreateTaskDto;
        }),
        { requireFuture: !isDraft },
      );
    }

    const coords = address ? await this.geocode(address) : null;

    await this.prismaService.$transaction(async (tx) => {
      if (taskIdsToDelete.length > 0) {
        await tx.task_skill_category.deleteMany({
          where: { task_id: { in: taskIdsToDelete } },
        });
        await tx.task.deleteMany({ where: { id: { in: taskIdsToDelete } } });
      }

      await tx.event.update({
        where: { id },
        data: {
          start: StartDate,
          end: EndDate,
          timezone,
          name,
          description,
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
          task: taskCreates.length ? { create: taskCreates } : undefined,
          media_association:
            Images !== undefined
              ? {
                  deleteMany: {},
                  create: Images.map(({ title, url }) => ({ title, url })),
                }
              : undefined,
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
    const issues = collectPublishIssues(event, now);
    if (issues.length > 0) throw this.notPublishable(issues);

    await this.transition(id, [event_status.draft], event_status.published, {
      user,
      data: { published_at: now },
      reason: 'Publication',
      conflictMessage: 'Cet événement est déjà publié.',
    });
    return this.findOne(id, user);
  }

  /**
   * Annulation (BL-EVT-04) : motif obligatoire, arrêt des candidatures, candidatures actives
   * passées `cancelled`, tâches `canceled`. Inscriptions et historique conservés.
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
          await tx.task.updateMany({
            where: { event_id: id, status: task_status.in_progress },
            data: { status: task_status.canceled },
          });
          const applications = await tx.user_apply_task.updateMany({
            where: {
              task: { event_id: id },
              state: { in: ACTIVE_APPLICATION_STATES },
            },
            data: { state: user_apply_task_state.cancelled },
          });
          const assignedVolunteers = await tx.task_assign.count({
            where: { task: { event_id: id } },
          });
          return {
            cancelledApplications: applications.count,
            assignedVolunteers,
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
    const issue = closeIssue(event.status, event.end, now);
    if (issue) throw conflict(issue, 'EVENT_NOT_CLOSABLE');

    await this.transition(id, ACTIVE_PUBLISHED_STATUSES, event_status.end, {
      user,
      data: { closed_at: now },
      reason: 'Clôture manuelle',
      conflictMessage: 'Cet événement est déjà clôturé.',
    });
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
        task: { some: { task_assign: { some: { user_id: user.userId } } } },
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
    const baseWhere: Prisma.eventWhereInput = {
      organization: managed,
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
        where: managed,
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    const counts = Object.fromEntries(
      Object.values(event_status).map((status) => [status, 0]),
    ) as Record<event_status, number>;
    for (const row of grouped) counts[row.status] = row._count._all;

    return {
      events: events.map(withVolunteerCounts),
      counts,
      organizations,
    };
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
        }
      : {};

    return {
      ...withVolunteerCounts({
        ...eventData,
        organization,
      }),
      canManage,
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
          start: true,
          end: true,
          number_of_volunteer: true,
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
      after?: (tx: Prisma.TransactionClient) => Promise<T>;
    },
  ): Promise<T | undefined> {
    return this.prismaService.$transaction(async (tx) => {
      const current = await tx.event.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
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
      return options.after ? options.after(tx) : undefined;
    });
  }

  /** Bénévoles inscrits (affectations) et candidatures actives sur l'événement. */
  private async countActiveParticipants(eventId: number) {
    const [assigned, applications] = await Promise.all([
      this.prismaService.task_assign.count({
        where: { task: { event_id: eventId } },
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

  /**
   * Données Prisma des nouvelles tâches. Le statut n'est jamais repris du client ; contrôles
   * minimaux (capacité, horaires), la gestion complète des tâches relevant du jalon 3b.
   */
  private async buildTaskCreates(
    tasks: CreateTaskDto[],
    { requireFuture = false }: { requireFuture?: boolean } = {},
  ): Promise<Prisma.taskCreateWithoutEventInput[]> {
    const result: Prisma.taskCreateWithoutEventInput[] = [];
    for (const task of tasks) {
      if (!task.name?.trim())
        throw new BadRequestException('Le nom de la tâche est obligatoire');
      if (
        !Number.isInteger(task.number_of_volunteer) ||
        task.number_of_volunteer < 1
      )
        throw new BadRequestException(
          `Tâche « ${task.name} » : la capacité doit être d'au moins un bénévole.`,
        );
      if (
        !task.start ||
        !task.end ||
        task.end.getTime() <= task.start.getTime()
      )
        throw new BadRequestException(
          `Tâche « ${task.name} » : la fin doit être postérieure au début.`,
        );
      if (requireFuture && task.start.getTime() <= Date.now())
        throw new BadRequestException(
          `Tâche « ${task.name} » : elle doit commencer dans le futur.`,
        );
      const categories = task.skill_category?.length
        ? [...new Set(task.skill_category)]
        : ['Autre'];
      for (const category of categories) {
        await this.categoryService.findOne(category);
      }
      result.push({
        name: task.name,
        description: task.description,
        type: task.type,
        status: task_status.in_progress,
        number_of_volunteer: task.number_of_volunteer,
        start: task.start,
        end: task.end,
        slot_task: (task.slot_task ?? []) as Prisma.InputJsonValue,
        task_skill_category: {
          create: categories.map((name) => ({
            skill_category: { connect: { name } },
          })),
        },
      });
    }
    return result;
  }
}
