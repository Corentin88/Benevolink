import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { PrismaService } from 'prisma/prisma.service';
import { DomainService } from 'src/domain/domain.service';
import { ClubService } from 'src/club/club.service';
import { CreateMediaAssociationDto } from 'src/media_association/dto/create-media_association.dto';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { user_role } from 'prisma/generated/prisma/enums';
import { TaskService } from 'src/task/task.service';

@Injectable()
export class EventService {
  constructor(private prismaService: PrismaService, private domainService: DomainService, private clubService: ClubService, private categoryService: SkillCategoryService, private geocodingService: GeocodingService, private taskService: TaskService) { }

  async create(createEventDto: CreateEventDto) {
    const { address, Domain, Images, Tasks, isPublish, organization, organization_id, StartDate, EndDate, ...rest } = createEventDto

    if (isPublish) {
      if (EndDate.getTime() < StartDate.getTime())
        throw new BadRequestException('End Date before Start Date')

      const organizationDB = await this.clubService.findOne(organization_id)
      if (organizationDB.name != organization)
        throw new BadRequestException("Club Name wrong")

      if (!rest.name || !rest.description || !EndDate || !StartDate || !organization) {
        throw new BadRequestException("All fields should be filled before publishing")
      }
    }

    const EventDomains = Domain && Domain.length > 0 ? Domain : ['Autre'];
    for (const domain of EventDomains) {
      const d = await this.domainService.findOne(domain);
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
                connect: { name: cat }
              }
            }))
          }
        };
      })
    );


    const DEFAULT_EVENT_IMAGE_URL = "https://weezevent.com/wp-content/uploads/2018/06/organiser-evenement-professionnel-original-weezevent.jpg"
    const mediaUrls: CreateMediaAssociationDto[] =
      Images && Images.length > 0
        ? Images
        : [{ title: "image par défaut", url: DEFAULT_EVENT_IMAGE_URL }];

    const coords = await this.geocodingService.geocodeAddress({
      num: address.num,
      street: address.street,
      city: address.city,
      postal_code: address.postal_code,
      country: address.country,
    })

    const Event = await this.prismaService.event.create({
      data: {
        start: StartDate,
        end: EndDate,
        is_publish: isPublish,
        status: "pending",
        organization: organization_id ? { connect: { id: organization_id } } : undefined,
        name: rest.name,
        description: rest.description,
        address: {
          create: {
            ...address,
            latitude: coords.latitude,
            longitude: coords.longitude
          }
        },
        event_domain: {
          create: EventDomains.map((domain) => ({ domain_name: domain })),
        },
        task: { create: tasksCleaned },
        media_association: {
          create: mediaUrls.map((img) => ({
            ...img
          })),
        },
      },
      include: {
        address: {
          omit: {
            created_at: true,
            updated_at: true
          }
        },
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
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
          }
        },
      }
    })

    let numberOfVolunteer = 0;
    let maxVolunteer = 0;

    Event.task.forEach((task) => {
      maxVolunteer += task.number_of_volunteer;
      numberOfVolunteer += task._count.task_assign;
    })

    return { ...Event, maxVolunteer: maxVolunteer, numberOfVolunteer: numberOfVolunteer, organization_name: Event.organization?.name };
  }

  async findAll(page: number = 1) {
    const limit = 20;
    const AllEvent = await this.prismaService.event.findMany({
      where: {
        status: {
          in: ["pending", "in_progress"]
        },
        is_publish: true
      },
      include: {
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
        address: {
          omit: {
            created_at: true,
            updated_at: true
          }
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true
          }
        },
        event_domain: {
          omit: {
            event_id: true,
          }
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
          in: ["pending", "in_progress"]
        },
        is_publish: true
      },
    })

    return { Event, totalPages: Math.ceil(totalPages / 20) };
  }
async findAllForMap() {
    const allEvents = await this.prismaService.event.findMany({
      where: {
        status: { in: ["pending", "in_progress"] },
        is_publish: true,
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
        organization: {
          omit: { address_id: true, id: true, description: true },
        },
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
  async findEventOrganizator(user) {
    const now = new Date();
    const ClubTab = await this.clubService.findAllByOwner(user.userId)
    let EventOrga: any[] = []
    for (const club of ClubTab) {
      const EventClub = await this.prismaService.event.findMany({
        where: {
          organization_id: club.id,
          start: {
            gte: now
          },
        },
        include: {
          task: {
            include: {
              task_assign: true,
              _count: {
                select: {
                  task_assign: true
                }
              }
            },
            omit: {
              event_id: true,
              created_at: true,
              updated_at: true
            }
          },
          organization: {
            omit: {
              address_id: true,
              id: true,
              description: true,
            }
          },
          address: {
            omit: {
              created_at: true,
              updated_at: true
            }
          },
          media_association: {
            omit: {
              id: true,
              organization_id: true,
              created_at: true,
              updated_at: true
            }
          },
          event_domain: {
            omit: {
              event_id: true,
            }
          },
        },
        take: 10
      })

      const formattedEventsClub = EventClub.map((event) => {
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

      EventOrga.push(...formattedEventsClub)
    }
    return EventOrga
  }

  async findEventVolunteer(user) {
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
        }
      },
      include: {
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
        address: {
          omit: {
            created_at: true,
            updated_at: true
          }
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true
          }
        },
        event_domain: {
          omit: {
            event_id: true,
          }
        },
      },
      take: 10
    })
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

  async findHomePage(role: user_role | "guest", user) {
    const now = new Date();

    const in15Days = new Date();
    in15Days.setDate(now.getDate() + 15);

    const EventUpcomingNF = await this.prismaService.event.findMany({
      where: {
        start: {
          gte: now,
          lte: in15Days
        },
        is_publish: true
      },
      include: {
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
        address: {
          omit: {
            created_at: true,
            updated_at: true
          }
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true
          }
        },
        event_domain: {
          omit: {
            event_id: true,
          }
        },
      },
      take: 10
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
        is_publish: true
      },
      include: {
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
        address: {
          omit: {
            created_at: true,
            updated_at: true
          }
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true
          }
        },
        event_domain: {
          omit: {
            event_id: true,
          }
        },
      },
      take: 10
    });

    const EventNeedNF = eventsNF.filter((event) => {
      if (event.task.length === 0) return false;

      let totalRate = 0;

      for (const task of event.task) {
        const signed = task.task_assign.length;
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

    const { Event, totalPages } = await this.findAll(1);

    if (role === user_role.organisator) {
      const YourEvent = await this.findEventOrganizator(user);
      return { EventUpcoming, EventNeed, Event, YourEvent, page: 1 };
    }

    if (role === user_role.volunteer) {
      const YourEvent = await this.findEventVolunteer(user);
      return { EventUpcoming, EventNeed, Event, YourEvent, page: 1 };
    }

    return { EventUpcoming, EventNeed, Event, page: 1 };
  }

  async findOne(id: number) {
    const EventById = await this.prismaService.event.findUnique({
      where: {
        id,
      },
      include: {
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
        address: {
          omit: {
            created_at: true,
            updated_at: true
          }
        },
        media_association: {
          omit: {
            id: true,
            organization_id: true,
            created_at: true,
            updated_at: true
          }
        },
        event_domain: {
          omit: {
            event_id: true,
          }
        },
      },
    })
    if (!EventById) {
      throw new NotFoundException('Event not found');
    }

    let numberOfVolunteer = 0;
    let maxVolunteer = 0;

    EventById.task.forEach((task) => {
      maxVolunteer += task.number_of_volunteer;
      numberOfVolunteer += task._count.task_assign;
    })

    return { ...EventById, maxVolunteer: maxVolunteer, numberOfVolunteer: numberOfVolunteer, organization_name: EventById.organization?.name };
  }

  async update(id: number, updateEventDto: UpdateEventDto, userId: number) {
    const { address, Domain, Images, Tasks, isPublish, organization, organization_id, StartDate, EndDate, ...rest } = updateEventDto

    if (isPublish) {
      if (!rest.name || !rest.description || !EndDate || !StartDate || !organization || !address || !Tasks || !organization_id) {
        throw new BadRequestException("All fields should be filled before publishing")
      }

      if (EndDate.getTime() < StartDate.getTime())
        throw new BadRequestException('End Date before Start Date')

      const organizationDB = await this.clubService.findOne(organization_id)
      if (organizationDB.name != organization)
        throw new BadRequestException("Club Name wrong")
      const organizationTab = await this.clubService.findAllByOwner(userId)
      const isValid = organizationTab.some((org) => org.id === organization_id);
      if (!isValid) {
        throw new ForbiddenException("Cette organisation ne vous appartient pas");
      }
    }

    const EventDomains = Domain && Domain.length > 0 ? Domain : ['Autre'];
    for (const domain of EventDomains) {
      const d = await this.domainService.findOne(domain);
    }

    const existingTasks = await this.taskService.findAllTaskOneEvent(id)
    const incomingTasks = Tasks ?? [];
    const existingIds = existingTasks.map(t => t.id);
    const incomingIds = incomingTasks.filter(t => t.id).map(t => t.id);
    const tasksToCreate = incomingTasks.filter(t => !t.id);
    const tasksToDelete = existingTasks.filter(
      t => !incomingIds.includes(t.id)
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

        const { skill_category, id,_count,task_assign, ...taskClean } = task;

        if (!taskClean.name) {
          throw new BadRequestException('Le nom de la tâche est obligatoire');
        }

        return {
          ...taskClean,
          name: taskClean.name,
          task_skill_category: {
            create: categories.map((cat) => ({
              skill_category: {
                connect: { name: cat }
              }
            }))
          }
        };
      })
    );

    // DELETE
    await Promise.all(
      tasksToDelete.map(async (task) => {

        const hasAssign = await this.prismaService.task_assign.count({
          where: { task_id: task.id }
        });

        if (hasAssign > 0) {
          throw new BadRequestException('Bénévole assigné à cette tache')
        }

        await this.prismaService.task.delete({
          where: { id: task.id }
        });
      })
    );

    const DEFAULT_EVENT_IMAGE_URL = "https://weezevent.com/wp-content/uploads/2018/06/organiser-evenement-professionnel-original-weezevent.jpg"
   const mediaUrls =
  Images && Images.length > 0
    ? Images.map(({ title, url }) => ({ title, url }))
    : [{ title: "image par défaut", url: DEFAULT_EVENT_IMAGE_URL }];

    if (!!address) {
      const coords = await this.geocodingService.geocodeAddress({
        num: address.num,
        street: address.street,
        city: address.city,
        postal_code: address.postal_code,
        country: address.country,
      })
    }

    let coords: { latitude: number; longitude: number } | null = null;
    if (address) {
      if (!address.city || !address.street || !address.country) {
        throw new BadRequestException("Adresse incomplète");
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


    const eventUpdate = await this.prismaService.event.update({
      where: {
        id,
      },
      data: {
        start: StartDate,
        end: EndDate,
        is_publish: isPublish,
        status: "pending",
        organization: organization_id ? { connect: { id: organization_id } } : undefined,
        name: rest.name,
        description: rest.description,
        address: address && coords
          ? existingEvent?.address_id
            ? {
              update: {
                where: { id: existingEvent.address_id },
                data: { ...address, latitude: coords.latitude, longitude: coords.longitude },
              },
            }
            : {
              create: { ...address, latitude: coords.latitude, longitude: coords.longitude },
            }
          : undefined,
        event_domain: {
          deleteMany: {},
          create: EventDomains.map((domain) => ({ domain_name: domain })),
        },
        task: { create: createdTasks },
        media_association: {
          deleteMany: {},
          create: mediaUrls.map((img) => ({ ...img })),
        },
      },
      include: {
        address: true,
        task: {
          include: {
            task_assign: true,
            _count: {
              select: {
                task_assign: true
              }
            }
          },
          omit: {
            event_id: true,
            created_at: true,
            updated_at: true
          }
        },
        organization: {
          omit: {
            address_id: true,
            id: true,
            description: true,
          }
        },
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
          }
        },
      }
    })

    return eventUpdate;
  }

  remove(id: number) {
    return `This action removes a #${id} event`;
  }
}
