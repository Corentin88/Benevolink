import {
  BadRequestException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { PrismaService } from 'prisma/prisma.service';
import { DomainService } from 'src/domain/domain.service';
import { ClubService } from 'src/club/club.service';
import { CreateMediaAssociationDto } from 'src/media_association/dto/create-media_association.dto';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { organization_status, user_role } from 'prisma/generated/prisma/enums';
import type { Prisma } from 'prisma/generated/prisma/client';
import { TaskService } from 'src/task/task.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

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

@Injectable()
export class EventService {
  constructor(
    private prismaService: PrismaService,
    private domainService: DomainService,
    private clubService: ClubService,
    private categoryService: SkillCategoryService,
    private geocodingService: GeocodingService,
    private taskService: TaskService,
    private resourceAccess: ResourceAccessService,
  ) {}

  async create(createEventDto: CreateEventDto, user: AuthUser) {
    const {
      address,
      Domain,
      Images,
      Tasks,
      isPublish,
      organization,
      organization_id,
      StartDate,
      EndDate,
      ...rest
    } = createEventDto;

    // S4 : l'événement doit être rattaché à une association gérée par l'utilisateur
    if (organization_id !== undefined && organization_id !== null) {
      await this.resourceAccess.assertCanManageOrganization(
        organization_id,
        user,
      );
      // Jalon 2a : pas de nouvel événement pour une association archivée ou suspendue (409)
      await this.resourceAccess.assertOrganizationActive(organization_id);
    } else if (!this.resourceAccess.isAdmin(user)) {
      throw new BadRequestException(
        "L'association de l'événement est obligatoire",
      );
    }

    if (isPublish) {
      if (EndDate.getTime() < StartDate.getTime())
        throw new BadRequestException('End Date before Start Date');

      const organizationDB = await this.clubService.findOne(organization_id);
      if (organizationDB.name != organization)
        throw new BadRequestException('Club Name wrong');

      if (
        !rest.name ||
        !rest.description ||
        !EndDate ||
        !StartDate ||
        !organization
      ) {
        throw new BadRequestException(
          'All fields should be filled before publishing',
        );
      }
    }

    const EventDomains = Domain && Domain.length > 0 ? Domain : ['Autre'];
    for (const domain of EventDomains) {
      await this.domainService.findOne(domain); // lève NotFoundException si le domaine n'existe pas
    }

    const tasksCleaned = await Promise.all(
      Tasks.map(async (task) => {
        const categories = task.skill_category?.length
          ? task.skill_category
          : ['Autre'];

        // Vérifie ou crée les catégories dans la DB si nécessaire
        for (const category of categories) {
          await this.categoryService.findOne(category);
        }

        const { skill_category, ...taskClean } = task;

        return {
          ...taskClean,
          task_skill_category: {
            create: (skill_category ?? categories).map((cat) => ({
              skill_category: {
                connect: { name: cat },
              },
            })),
          },
        };
      }),
    );

    const DEFAULT_EVENT_IMAGE_URL =
      'https://weezevent.com/wp-content/uploads/2018/06/organiser-evenement-professionnel-original-weezevent.jpg';
    // Seuls title et url sont écrits : un organization_id/event_id transmis ne doit pas
    // rattacher le média à une autre association
    const mediaUrls: CreateMediaAssociationDto[] =
      Images && Images.length > 0
        ? Images.map(({ title, url }) => ({ title, url }))
        : [{ title: 'image par défaut', url: DEFAULT_EVENT_IMAGE_URL }];

    const coords = await this.geocodingService.geocodeAddress({
      num: address.num,
      street: address.street,
      city: address.city,
      postal_code: address.postal_code,
      country: address.country,
    });

    const Event = await this.prismaService.event.create({
      data: {
        start: StartDate,
        end: EndDate,
        is_publish: isPublish,
        status: 'pending',
        organization: organization_id
          ? { connect: { id: organization_id } }
          : undefined,
        name: rest.name,
        description: rest.description,
        address: {
          create: {
            ...address,
            latitude: coords.latitude,
            longitude: coords.longitude,
          },
        },
        event_domain: {
          create: EventDomains.map((domain) => ({ domain_name: domain })),
        },
        task: { create: tasksCleaned },
        media_association: {
          create: mediaUrls.map((img) => ({
            ...img,
          })),
        },
      },
      include: {
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        media_association: {
          select: {
            title: true,
            url: true,
            id: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
    });

    let numberOfVolunteer = 0;
    let maxVolunteer = 0;

    Event.task.forEach((task) => {
      maxVolunteer += task.number_of_volunteer;
      numberOfVolunteer += task._count.task_assign;
    });

    return {
      ...Event,
      maxVolunteer: maxVolunteer,
      numberOfVolunteer: numberOfVolunteer,
      organization_name: Event.organization?.name,
    };
  }

  async findAll(page: number = 1) {
    const limit = 20;
    const AllEvent = await this.prismaService.event.findMany({
      where: {
        status: {
          in: ['pending', 'in_progress'],
        },
        is_publish: true,
        ...ACTIVE_ORGANIZATION,
      },
      include: {
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
      skip: (page - 1) * limit,
      take: limit,
    });

    const Event = AllEvent.map((event) => {
      let numberOfVolunteer = 0;
      let maxVolunteer = 0;

      event.task.forEach((task) => {
        maxVolunteer += task.number_of_volunteer;
        numberOfVolunteer += task._count.task_assign;
      });
      return {
        ...event,
        maxVolunteer,
        numberOfVolunteer,
        organization_name: event.organization?.name,
      };
    });
    const totalPages = await this.prismaService.event.count({
      where: {
        status: {
          in: ['pending', 'in_progress'],
        },
        is_publish: true,
        ...ACTIVE_ORGANIZATION,
      },
    });

    return { Event, totalPages: Math.ceil(totalPages / 20) };
  }
  async findAllForMap() {
    const allEvents = await this.prismaService.event.findMany({
      where: {
        status: { in: ['pending', 'in_progress'] },
        is_publish: true,
        ...ACTIVE_ORGANIZATION,
        // On ne garde que ceux qui ont des coordonnées GPS
        address: {
          latitude: { not: null },
          longitude: { not: null },
        },
      },
      include: {
        address: {
          omit: { created_at: true, updated_at: true },
        },
        media_association: {
          omit: {
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
          take: 1, // une seule image suffit pour la card
        },
        event_domain: {
          omit: { event_id: true },
        },
        task: {
          include: {
            _count: { select: { task_assign: true } },
          },
          omit: { event_id: true, created_at: true, updated_at: true },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
      },
    });

    return allEvents.map((event) => {
      let numberOfVolunteer = 0;
      let maxVolunteer = 0;
      event.task.forEach((task) => {
        maxVolunteer += task.number_of_volunteer;
        numberOfVolunteer += task._count.task_assign;
      });
      return {
        ...event,
        maxVolunteer,
        numberOfVolunteer,
        organization_name: event.organization?.name,
      };
    });
  }
  async findEventOrganizator(user: AuthUser) {
    const now = new Date();
    // Associations possédées ou gérées : un gestionnaire voit aussi leurs événements
    const ClubTab = await this.prismaService.organization.findMany({
      where: ResourceAccessService.managedOrganizationsWhere(user.userId),
      select: { id: true },
    });
    const EventOrga: Awaited<
      ReturnType<EventService['findUpcomingClubEvents']>
    > = [];
    for (const club of ClubTab) {
      EventOrga.push(...(await this.findUpcomingClubEvents(club.id, now)));
    }
    return EventOrga;
  }

  /** Événements à venir d'une association, avec le nombre de bénévoles inscrits et attendus. */
  private async findUpcomingClubEvents(clubId: number, now: Date) {
    const EventClub = await this.prismaService.event.findMany({
      where: {
        organization_id: clubId,
        start: {
          gte: now,
        },
      },
      include: {
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
      take: 10,
    });

    return EventClub.map((event) => {
      let numberOfVolunteer = 0;
      let maxVolunteer = 0;

      event.task.forEach((task) => {
        maxVolunteer += task.number_of_volunteer;
        numberOfVolunteer += task._count.task_assign;
      });

      return {
        ...event,
        maxVolunteer,
        numberOfVolunteer,
        organization_name: event.organization?.name,
      };
    });
  }

  async findEventVolunteer(user: AuthUser) {
    const now = new Date();
    const eventNF = await this.prismaService.event.findMany({
      where: {
        task: {
          some: {
            task_assign: {
              some: {
                user_id: user.userId,
              },
            },
          },
        },
        start: {
          gte: now,
        },
        is_publish: true, // un événement repassé en brouillon n'est plus exposé aux bénévoles
      },
      include: {
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
      take: 10,
    });
    const EventVolunteer = eventNF.map((event) => {
      let numberOfVolunteer = 0;
      let maxVolunteer = 0;

      event.task.forEach((task) => {
        maxVolunteer += task.number_of_volunteer;
        numberOfVolunteer += task._count.task_assign;
      });

      return {
        ...event,
        maxVolunteer,
        numberOfVolunteer,
        organization_name: event.organization?.name,
      };
    });

    return EventVolunteer;
  }

  async findHomePage(role: user_role | 'guest', user: AuthUser | undefined) {
    const now = new Date();

    const in15Days = new Date();
    in15Days.setDate(now.getDate() + 15);

    const EventUpcomingNF = await this.prismaService.event.findMany({
      where: {
        start: {
          gte: now,
          lte: in15Days,
        },
        is_publish: true,
        ...ACTIVE_ORGANIZATION,
      },
      include: {
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
      take: 10,
    });

    const EventUpcoming = EventUpcomingNF.map((event) => {
      let numberOfVolunteer = 0;
      let maxVolunteer = 0;

      event.task.forEach((task) => {
        maxVolunteer += task.number_of_volunteer;
        numberOfVolunteer += task._count.task_assign;
      });

      return {
        ...event,
        maxVolunteer,
        numberOfVolunteer,
        organization_name: event.organization?.name,
      };
    });

    const in60Days = new Date();
    in60Days.setDate(now.getDate() + 60);
    const eventsNF = await this.prismaService.event.findMany({
      where: {
        start: {
          gte: now,
          lte: in60Days,
        },
        is_publish: true,
        ...ACTIVE_ORGANIZATION,
      },
      include: {
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
      take: 10,
    });

    const EventNeedNF = eventsNF.filter((event) => {
      if (event.task.length === 0) return false;

      let totalRate = 0;

      for (const task of event.task) {
        const signed = task._count.task_assign;
        const needed = task.number_of_volunteer;

        const rate = needed === 0 ? 1 : signed / needed;

        totalRate += rate;
      }

      const averageRate = totalRate / event.task.length;

      return averageRate < 0.2;
    });

    const EventNeed = EventNeedNF.map((event) => {
      let numberOfVolunteer = 0;
      let maxVolunteer = 0;

      event.task.forEach((task) => {
        maxVolunteer += task.number_of_volunteer;
        numberOfVolunteer += task._count.task_assign;
      });

      return {
        ...event,
        maxVolunteer,
        numberOfVolunteer,
        organization_name: event.organization?.name,
      };
    });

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

  async findOne(id: number, user?: AuthUser) {
    const EventById = await this.prismaService.event.findUnique({
      where: {
        id,
      },
      include: {
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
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
        address: {
          omit: {
            created_at: true,
            updated_at: true,
          },
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
    });
    // Brouillon ou association non active non autorisés : même réponse qu'un événement inexistant
    if (!EventById || !this.resourceAccess.canViewEvent(EventById, user)) {
      throw new NotFoundException('Event not found');
    }
    const { organization: organizationWithAccess, ...eventData } = EventById;
    const { organization_manager: _managerRows, ...organizationData } =
      organizationWithAccess ?? { organization_manager: [] };

    let numberOfVolunteer = 0;
    let maxVolunteer = 0;

    EventById.task.forEach((task) => {
      maxVolunteer += task.number_of_volunteer;
      numberOfVolunteer += task._count.task_assign;
    });

    return {
      ...eventData,
      organization: organizationWithAccess ? organizationData : null,
      maxVolunteer: maxVolunteer,
      numberOfVolunteer: numberOfVolunteer,
      organization_name: organizationWithAccess?.name,
    };
  }

  async update(id: number, updateEventDto: UpdateEventDto, user: AuthUser) {
    const {
      address,
      Domain,
      Images,
      Tasks,
      isPublish,
      organization,
      organization_id,
      StartDate,
      EndDate,
      ...rest
    } = updateEventDto;

    // S3 : l'utilisateur doit gérer l'association actuelle de l'événement...
    const currentEvent = await this.resourceAccess.assertCanManageEvent(
      id,
      user,
    );
    // ... et l'association cible en cas de rattachement à une autre association
    if (
      organization_id !== undefined &&
      organization_id !== null &&
      organization_id !== currentEvent.organization_id
    ) {
      await this.resourceAccess.assertCanManageOrganization(
        organization_id,
        user,
      );
      // Pas de rattachement à une association archivée ou suspendue (409), comme à la création
      await this.resourceAccess.assertOrganizationActive(organization_id);
    }

    if (isPublish) {
      if (
        !rest.name ||
        !rest.description ||
        !EndDate ||
        !StartDate ||
        !organization ||
        !address ||
        !Tasks ||
        !organization_id
      ) {
        throw new BadRequestException(
          'All fields should be filled before publishing',
        );
      }

      if (EndDate.getTime() < StartDate.getTime())
        throw new BadRequestException('End Date before Start Date');

      const organizationDB = await this.clubService.findOne(organization_id);
      if (organizationDB.name != organization)
        throw new BadRequestException('Club Name wrong');
    }

    const EventDomains = Domain && Domain.length > 0 ? Domain : ['Autre'];
    for (const domain of EventDomains) {
      await this.domainService.findOne(domain); // lève NotFoundException si le domaine n'existe pas
    }

    const existingTasks = await this.taskService.findAllTaskOneEvent(id);
    const incomingTasks = Tasks ?? [];
    const incomingIds = incomingTasks.filter((t) => t.id).map((t) => t.id);
    const tasksToCreate = incomingTasks.filter((t) => !t.id);
    const tasksToDelete = existingTasks.filter(
      (t) => !incomingIds.includes(t.id),
    );

    // CREATE
    const createdTasks = await Promise.all(
      tasksToCreate.map(async (task) => {
        const categories = task.skill_category?.length
          ? task.skill_category
          : ['Autre'];

        for (const category of categories) {
          await this.categoryService.findOne(category);
        }

        const { skill_category, id, _count, task_assign, ...taskClean } = task;

        if (!taskClean.name) {
          throw new BadRequestException('Le nom de la tâche est obligatoire');
        }

        return {
          ...taskClean,
          name: taskClean.name,
          task_skill_category: {
            create: categories.map((cat) => ({
              skill_category: {
                connect: { name: cat },
              },
            })),
          },
        };
      }),
    );

    // DELETE
    await Promise.all(
      tasksToDelete.map(async (task) => {
        const hasAssign = await this.prismaService.task_assign.count({
          where: { task_id: task.id },
        });

        if (hasAssign > 0) {
          throw new BadRequestException('Bénévole assigné à cette tache');
        }

        await this.prismaService.task.delete({
          where: { id: task.id },
        });
      }),
    );

    const DEFAULT_EVENT_IMAGE_URL =
      'https://weezevent.com/wp-content/uploads/2018/06/organiser-evenement-professionnel-original-weezevent.jpg';
    const mediaUrls =
      Images && Images.length > 0
        ? Images.map(({ title, url }) => ({ title, url }))
        : [{ title: 'image par défaut', url: DEFAULT_EVENT_IMAGE_URL }];

    let coords: { latitude: number; longitude: number } | null = null;
    if (address) {
      if (!address.city || !address.street || !address.country) {
        throw new BadRequestException('Adresse incomplète');
      }
      coords = await this.geocodingService.geocodeAddress({
        num: address.num,
        street: address.street,
        city: address.city,
        postal_code: address.postal_code,
        country: address.country,
      });
    }

    const existingEvent = await this.prismaService.event.findUnique({
      where: { id },
      select: { address_id: true },
    });
    // L'id éventuel transmis dans le DTO ne doit jamais être écrit : seule l'adresse de l'événement est modifiable
    const { id: _addressId, ...addressData } =
      address ?? ({} as NonNullable<typeof address>);

    const eventUpdate = await this.prismaService.event.update({
      where: {
        id,
      },
      data: {
        start: StartDate,
        end: EndDate,
        is_publish: isPublish,
        status: 'pending',
        organization: organization_id
          ? { connect: { id: organization_id } }
          : undefined,
        name: rest.name,
        description: rest.description,
        address:
          address && coords
            ? existingEvent?.address_id
              ? {
                  update: {
                    where: { id: existingEvent.address_id },
                    data: {
                      ...addressData,
                      latitude: coords.latitude,
                      longitude: coords.longitude,
                    },
                  },
                }
              : {
                  create: {
                    ...addressData,
                    latitude: coords.latitude,
                    longitude: coords.longitude,
                  },
                }
            : undefined,
        event_domain: {
          deleteMany: {},
          create: EventDomains.map((domain) => ({ domain_name: domain })),
        },
        // UpdateTaskDto ne rend pas obligatoires les champs requis par Prisma (description, dates…) :
        // une tâche incomplète est rejetée ici par Prisma. Validation à renforcer côté métier.
        task: {
          create: createdTasks as Prisma.taskCreateWithoutEventInput[],
        },
        media_association: {
          deleteMany: {},
          create: mediaUrls.map((img) => ({ ...img })),
        },
      },
      include: {
        address: true,
        task: {
          include: {
            _count: {
              select: {
                task_assign: true,
              },
            },
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true,
          },
        },
        organization: { omit: ORGANIZATION_PUBLIC_OMIT },
        media_association: {
          select: {
            title: true,
            url: true,
            id: true,
          },
        },
        event_domain: {
          omit: {
            event_id: true,
          },
        },
      },
    });

    return eventUpdate;
  }

  async remove(id: number, user: AuthUser): Promise<never> {
    await this.resourceAccess.assertCanManageEvent(id, user);
    throw new NotImplementedException(
      "La suppression d'un événement n'est pas encore disponible",
    );
  }
}
