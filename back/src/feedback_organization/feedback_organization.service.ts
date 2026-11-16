import {
  Injectable,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { CreateFeedbackOrganizationDto } from './dto/create-feedback_organization.dto';
import { feedback_organization } from 'prisma/generated/prisma/client';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

@Injectable()
export class FeedbackOrganizationService {
  constructor(
    private prismaService: PrismaService,
    private resourceAccess: ResourceAccessService,
  ) {}

  async create(
    createDto: CreateFeedbackOrganizationDto,
  ): Promise<feedback_organization> {
    return this.prismaService.feedback_organization.create({
      data: {
        recommendation: createDto.recommendation,
        description: createDto.description ?? null,
        user_id: createDto.user_id,
        task_id: createDto.task_id,
      },
    });
  }

  async createMany(
    eventId: number,
    createDtos: CreateFeedbackOrganizationDto[],
    user: AuthUser,
  ): Promise<feedback_organization[]> {
    // S6 : l'utilisateur doit gérer l'association de l'événement
    await this.resourceAccess.assertCanManageEvent(eventId, user);

    if (createDtos.length === 0) return [];

    // Pas deux évaluations du même bénévole pour la même tâche dans un même envoi
    const pairKey = (taskId: number, userId: number) => `${taskId}:${userId}`;
    const requestedPairs = new Set(
      createDtos.map((dto) => pairKey(dto.task_id, dto.user_id)),
    );
    if (requestedPairs.size !== createDtos.length) {
      throw new BadRequestException(
        'Évaluations en double pour un même bénévole et une même tâche',
      );
    }

    // Chaque évaluation doit viser un bénévole réellement assigné à une tâche de CET événement
    const assignments = await this.prismaService.task_assign.findMany({
      where: {
        task_id: { in: [...new Set(createDtos.map((dto) => dto.task_id))] },
        task: { event_id: eventId },
        // Une affectation annulée n'ouvre pas droit à évaluation
        status: { not: 'cancelled' as const },
      },
      select: { task_id: true, user_id: true },
    });
    const allowedPairs = new Set(
      assignments.map((a) => pairKey(a.task_id, a.user_id)),
    );
    const invalid = createDtos.filter(
      (dto) => !allowedPairs.has(pairKey(dto.task_id, dto.user_id)),
    );
    if (invalid.length > 0) {
      throw new ForbiddenException(
        'Évaluation impossible : bénévole non assigné à une tâche de cet événement',
      );
    }

    // Création atomique : tout ou rien
    return this.prismaService.$transaction(
      createDtos.map((dto) =>
        this.prismaService.feedback_organization.create({
          data: {
            recommendation: dto.recommendation,
            description: dto.description ?? null,
            user_id: dto.user_id,
            task_id: dto.task_id,
          },
        }),
      ),
    );
  }

  // Récupère tous les feedbacks pour une tâche donnée
  async findAllByTask(taskId: number): Promise<feedback_organization[]> {
    return this.prismaService.feedback_organization.findMany({
      where: { task_id: taskId },
    });
  }

  // Récupère les notifications des associations gérées (propriétaire ou gestionnaire)
  async getNotifications(organizatorId: number) {
    const clubs = await this.prismaService.organization.findMany({
      where: ResourceAccessService.managedOrganizationsWhere(organizatorId),
      select: { id: true },
    });

    if (clubs.length === 0) return []; // Si l'organisateur n'a pas de clubs, retourner un tableau vide

    const clubIds = clubs.map((club) => club.id); // création d'un tableau d'IDs des clubs de l'organisateur

    const events = await this.prismaService.event.findMany({
      where: {
        organization_id: { in: clubIds },
        status: 'end', // Seulement les événements terminés (jamais un brouillon)
      },
      select: {
        id: true,
        name: true,
        end: true,
        organization: {
          select: {
            name: true,
          },
        },
        media_association: {
          select: { id: true, url: true, title: true },
          take: 1,
        },
        task: {
          select: {
            id: true,
            task_assign: {
              where: { status: { not: 'cancelled' as const } },
              select: { user_id: true }, // On ne récupère que l'ID de l'utilisateur assigné
            },
            feedback_organization: {
              select: { user_id: true },
            },
          },
        },
      },
    });

    // On parcourt chaque tâche pour calculer le nombre de feedbacks manquants
    const notifications = events
      .map((event) => {
        let totalAssigned = 0;
        let feedbackDone = 0;
        // On parcourt chaque tâche de l'événement
        for (const task of event.task) {
          const doneIds = new Set(
            task.feedback_organization.map((feedback) => feedback.user_id),
          ); // Set sert à éviter les doublons, un feedback par bénévole et par tâche

          // On parcourt chaque assignation de la tâche
          for (const assign of task.task_assign) {
            totalAssigned++;
            if (doneIds.has(assign.user_id)) feedbackDone++; // Si le bénévole a déjà donné son feedback
          }
        }
        // On calcule le nombre de feedbacks manquants, permet d'afficher une notification si nécessaire
        const feedbackMissing = totalAssigned - feedbackDone;

        return {
          eventId: event.id,
          eventName: event.name,
          eventImage: event.media_association?.[0]?.url,
          organizationName: event.organization?.name,
          eventEnd: event.end?.toISOString(), // On retourne la date de fin de l'événement au format ISO pour avoir une date dans le fuseau horaire local
          totalAssigned,
          feedbackDone,
          feedbackMissing,
        };
      })
      .filter((notif) => notif.feedbackMissing > 0 && notif.totalAssigned > 0); // On ne retourne que les taches avec au moins un bénévole assigné

    return notifications;
  }

  // Récupère les données de la page de feedback pour un événement
  async getFeedbackPageData(eventId: number, user: AuthUser) {
    // Contrôle centralisé : 404 si l'événement n'existe pas, 403 si l'association n'est pas gérée par l'utilisateur
    await this.resourceAccess.assertCanManageEvent(eventId, user);

    const event = await this.prismaService.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        name: true,
        end: true,
        organization_id: true,
        task: {
          select: {
            id: true,
            name: true,
            task_assign: {
              where: { status: { not: 'cancelled' as const } },
              select: {
                user: {
                  select: {
                    id: true,
                    profil: {
                      select: {
                        first_name: true,
                        last_name: true,
                        profil_picture: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!event) throw new ForbiddenException('Accès interdit');

    // Récupération des données des bénévoles pour chaque tâche
    const tasksWithFeedback = await Promise.all(
      event.task.map(async (task) => {
        const existingFeedbacks = await this.findAllByTask(task.id);
        const feedbackUserIds = new Set(
          existingFeedbacks.map((feedback) => feedback.user_id),
        );

        const volunteers = task.task_assign.map((assign) => ({
          id: assign.user.id,
          first_name: assign.user.profil[0]?.first_name ?? '', // Prénom du bénévole
          last_name: assign.user.profil[0]?.last_name ?? '', // Nom du bénévole
          profil_picture: assign.user.profil[0]?.profil_picture ?? null, // Photo de profil du bénévole
          hasFeedback: feedbackUserIds.has(assign.user.id), // Permet d'afficher un badge sur le bénévole si il a déjà donné son feedback
        }));

        return { id: task.id, name: task.name, volunteers };
      }),
    );

    return {
      // Données de l'événement
      event: { id: event.id, name: event.name, end: event.end?.toISOString() },
      // Données des tâches avec les bénévoles et leurs feedbacks
      tasks: tasksWithFeedback,
    };
  }
}
