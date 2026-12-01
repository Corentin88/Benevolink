import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { CreateAddressDto } from 'src/address/dto/create-address.dto';
import { sanitizePractical } from 'src/discovery/practical-info';
import {
  assignment_status,
  event_status,
  schedule_change_kind,
  schedule_change_scope,
  skill_status,
  task_slot_status,
  task_status,
  task_type,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import {
  EDITABLE_EVENT_STATUSES,
  collectPublishIssues,
  liveSlots,
  slotTimingIssue,
} from 'src/event/event-rules';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { UpdateSlotDto } from './dto/update-slot.dto';
import { AddSlotDto } from './dto/add-slot.dto';
import {
  ACTIVE_APPLICATION_STATES,
  ENGAGED_ASSIGNMENT_STATUSES,
  SEAT_HOLDING,
  TASK_INCLUDE,
  presentTask,
} from './task-view';
import { deriveTaskPeriod, refreshTaskDerived } from './task-derived';
import { resolveCategory } from './task-category';

type Tx = Prisma.TransactionClient;

interface EventContext {
  id: number;
  status: event_status;
  start: Date | null;
  end: Date | null;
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

const STALE = () =>
  conflict(
    'Cet élément a été modifié entre-temps par un autre membre de l’équipe : rechargez la page.',
    'STALE_VERSION',
  );

/**
 * Tâches et créneaux d'un événement (BL-TASK-01..03, jalon 3b).
 *
 * Garanties :
 *  - droits vérifiés sur l'association de l'événement (propriétaire, gestionnaire, admin) ;
 *  - événement clôturé ou annulé : lecture seule ;
 *  - aucun créneau supprimé ni aucune capacité réduite sous les affectations existantes ;
 *  - horaires d'un créneau occupé modifiables uniquement par le report avec reconfirmation
 *    (`POST /task-slot/:id/reschedule`, ScheduleService) ; changements mineurs historisés ;
 *  - compétences recherchées : compétences publiées du catalogue (`task_skill`) ;
 *  - catégorie de mission (6b, `task_skill_category`) : une catégorie non archivée, choisie par
 *    l'organisateur, obligatoire hors brouillon ; figée dès qu'une participation est validée ;
 *  - verrou optimiste (`version`) contre les éditions concurrentes et verrou de ligne
 *    (SELECT … FOR UPDATE) sur la tâche / le créneau pendant la modification, que la future
 *    acceptation des candidatures (lot 4) prendra aussi ;
 *  - un événement publié reste publiable après chaque modification (sinon annulation en bloc) ;
 *  - période et nombre de bénévoles de la tâche recalculés depuis ses créneaux non annulés.
 */
@Injectable()
export class TaskService {
  constructor(
    private prismaService: PrismaService,
    private resourceAccess: ResourceAccessService,
    @Optional() private geocoding?: GeocodingService,
  ) {}

  /** Lot 8 : adresse spécifique d'une mission (géocodée ; fournisseur indisponible = sans coordonnées). */
  private async taskAddress(address: CreateAddressDto) {
    if (!address.city || !address.postal_code || !address.country)
      throw new BadRequestException('Adresse de mission incomplète');
    const coords = this.geocoding
      ? await this.geocoding.geocodeAddress(address)
      : { latitude: null, longitude: null };
    return {
      num: address.num ?? null,
      street: address.street ?? null,
      city: address.city,
      postal_code: address.postal_code,
      country: address.country,
      ...coords,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Lectures
  // ---------------------------------------------------------------------------------------------

  async findAll() {
    return this.prismaService.task.findMany();
  }

  async findAllActiveTask() {
    return this.prismaService.task.findMany({
      where: { status: { in: [task_status.in_progress] } },
    });
  }

  /**
   * Missions du bénévole connecté sur un événement : tâches où il a une affectation non annulée,
   * avec SES créneaux et leur statut (`change_pending` : nouvel horaire à reconfirmer).
   */
  async findEventUserTask(userId: number, eventId: number) {
    if (userId === undefined || userId === 0) {
      return [];
    }
    const mine = {
      user_id: userId,
      status: { not: assignment_status.cancelled },
    } satisfies Prisma.task_assignWhereInput;
    const tasks = await this.prismaService.task.findMany({
      where: { event_id: eventId, task_assign: { some: mine } },
      include: {
        ...TASK_INCLUDE.include,
        task_assign: {
          where: mine,
          select: {
            id: true,
            status: true,
            slot: {
              select: { id: true, start: true, end: true, status: true },
            },
          },
        },
      },
      omit: TASK_INCLUDE.omit,
    });
    return tasks.map(({ task_assign, ...task }) => ({
      ...presentTask(task),
      myAssignments: task_assign.map((a) => ({
        id: a.id,
        status: a.status,
        slot: a.slot,
      })),
    }));
  }

  async findOne(id: number) {
    return this.prismaService.task.findUnique({ where: { id } });
  }

  async findAllTaskOneEvent(eventId: number) {
    const tasks = await this.prismaService.task.findMany({
      where: { event_id: eventId },
      ...TASK_INCLUDE,
      orderBy: [{ start: 'asc' }, { id: 'asc' }],
    });
    return tasks.map((task) => presentTask(task));
  }

  private async presentOne(taskId: number) {
    const task = await this.prismaService.task.findUniqueOrThrow({
      where: { id: taskId },
      ...TASK_INCLUDE,
    });
    return presentTask(task);
  }

  // ---------------------------------------------------------------------------------------------
  // Tâches
  // ---------------------------------------------------------------------------------------------

  async createTask(eventId: number, dto: CreateTaskDto, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(eventId, user, 'tasks');
    const event = await this.loadEditableEvent(eventId);
    const skills = await this.resolveSkills(dto.skills ?? []);
    const category = dto.category
      ? await resolveCategory(this.prismaService, dto.category)
      : null;
    const assertNewTask = (ctx: EventContext) => {
      // Brouillon : catégorie exigée à la publication ; événement publié : dès la création
      if (!category && ctx.status !== event_status.draft)
        throw new BadRequestException({
          statusCode: 400,
          error: 'Bad Request',
          message: 'Choisissez la catégorie de la mission.',
          code: 'CATEGORY_REQUIRED',
        });
      dto.slots.forEach((slot, index) =>
        this.assertSlotValid(ctx, dto.type, slot, `Créneau ${index + 1}`),
      );
    };
    assertNewTask(event);
    const practical = sanitizePractical(dto.practicalInfo);
    const specific = dto.address ? await this.taskAddress(dto.address) : null;

    const created = await this.prismaService.$transaction(async (tx) => {
      // C2 : événement relu sous verrou partagé (publication, report, clôture concurrents)
      const locked = await this.lockEditableEvent(tx, event.id);
      assertNewTask(locked);
      const derived = deriveTaskPeriod(
        dto.slots.map((s) => ({ ...s, status: task_slot_status.open })),
      );
      const task = await tx.task.create({
        data: {
          event_id: eventId,
          name: dto.name.trim(),
          description: dto.description.trim(),
          type: dto.type,
          // Événement annulé exclu plus haut : une nouvelle tâche est toujours active
          status: task_status.in_progress,
          start: derived.start!,
          end: derived.end!,
          number_of_volunteer: derived.capacity,
          slot_task: [],
          practical_info: practical ?? undefined,
          address_id: specific
            ? (
                await tx.address.create({
                  data: specific,
                  select: { id: true },
                })
              ).id
            : undefined,
          slots: {
            create: dto.slots.map(({ start, end, capacity }) => ({
              start,
              end,
              capacity,
            })),
          },
          task_skill: {
            create: skills.map((skill_name) => ({ skill_name })),
          },
          task_skill_category: {
            create: category ? [{ skill_CATEGORY_NAME: category }] : [],
          },
        },
        select: { id: true },
      });
      await this.assertStillPublishable(tx, locked);
      return task;
    });
    return this.presentOne(created.id);
  }

  async updateTask(taskId: number, dto: UpdateTaskDto, user: AuthUser) {
    const { event } = await this.loadTaskForWrite(taskId, user);
    const practical =
      dto.practicalInfo !== undefined
        ? sanitizePractical(dto.practicalInfo)
        : undefined;
    const specificAddress = dto.address
      ? await this.taskAddress(dto.address)
      : null;
    const skills =
      dto.skills !== undefined
        ? await this.resolveSkills(dto.skills)
        : undefined;
    // Catégorie inchangée (même archivée depuis) : aucune vérification, aucune écriture
    const before = await this.prismaService.task_skill_category.findMany({
      where: { task_id: taskId },
      select: { skill_CATEGORY_NAME: true },
    });
    const unchanged =
      before.length === 1 &&
      before[0].skill_CATEGORY_NAME === dto.category?.trim();
    const category =
      dto.category !== undefined && !unchanged
        ? await resolveCategory(this.prismaService, dto.category)
        : undefined;

    await this.prismaService.$transaction(async (tx) => {
      const locked = await this.lockEditableEvent(tx, event.id);
      await this.lockTask(tx, taskId);
      const task = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        select: {
          version: true,
          type: true,
          slots: { select: { start: true, end: true, status: true } },
          task_skill_category: { select: { skill_CATEGORY_NAME: true } },
        },
      });
      if (task.version !== dto.version) throw STALE();
      const current = task.task_skill_category.map(
        (c) => c.skill_CATEGORY_NAME,
      );
      const recategorize =
        category !== undefined &&
        !(current.length === 1 && current[0] === category);
      // Participation déjà validée : la classification de la mission est figée (pas de
      // manipulation des réalisations acquises ni de badge rétroactif). Sous verrou de la tâche,
      // que le pointage prend aussi.
      if (recategorize) {
        const validated = await tx.karma_event.count({
          where: {
            kind: 'participation',
            status: 'confirmed',
            slot: { task_id: taskId },
          },
        });
        if (validated > 0)
          throw conflict(
            'Des participations ont déjà été validées sur cette mission : sa catégorie ne peut plus changer.',
            'CATEGORY_LOCKED',
          );
      }

      // Changement de phase : chaque créneau actif doit rester cohérent avec la nouvelle phase
      if (dto.type && dto.type !== task.type) {
        liveSlots(task.slots).forEach((slot, index) =>
          this.assertSlotValid(
            locked,
            dto.type!,
            slot,
            `Créneau ${index + 1}`,
            {
              allowPast: true,
            },
          ),
        );
      }

      await tx.task.update({
        where: { id: taskId },
        data: {
          name: dto.name?.trim(),
          description: dto.description?.trim(),
          type: dto.type,
          practical_info:
            practical === undefined ? undefined : (practical ?? Prisma.DbNull),
          address:
            dto.address === undefined
              ? undefined
              : dto.address === null
                ? { disconnect: true }
                : { create: specificAddress! },
          version: { increment: 1 },
          task_skill: skills
            ? {
                deleteMany: {},
                create: skills.map((skill_name) => ({ skill_name })),
              }
            : undefined,
          task_skill_category: recategorize
            ? {
                deleteMany: {},
                create: [{ skill_CATEGORY_NAME: category }],
              }
            : undefined,
        },
      });
      await this.assertStillPublishable(tx, locked);
    });
    return this.presentOne(taskId);
  }

  /**
   * Suppression d'une tâche jamais utilisée (ni inscription, ni candidature, ni suivi, ni avis).
   * Sinon 409 : l'historique des bénévoles n'est jamais effacé silencieusement.
   */
  async deleteTask(taskId: number, version: number, user: AuthUser) {
    const { event } = await this.loadTaskForWrite(taskId, user);
    await this.prismaService.$transaction(async (tx) => {
      const locked = await this.lockEditableEvent(tx, event.id);
      await this.lockTask(tx, taskId);
      const task = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        select: {
          version: true,
          name: true,
          _count: {
            select: {
              task_assign: true,
              user_apply_task: true,
              task_tracking: true,
              feedback_organization: true,
            },
          },
        },
      });
      if (task.version !== version) throw STALE();
      if (Object.values(task._count).some((count) => count > 0))
        throw conflict(
          `La tâche « ${task.name} » a des bénévoles inscrits, des candidatures ou un historique : elle ne peut pas être supprimée. Fermez plutôt ses créneaux.`,
          'TASK_HAS_VOLUNTEERS',
        );
      await tx.task_skill_category.deleteMany({ where: { task_id: taskId } });
      await tx.task_slot.deleteMany({ where: { task_id: taskId } });
      await tx.task.delete({ where: { id: taskId } });
      await this.assertStillPublishable(tx, locked);
    });
    return { id: taskId, deleted: true };
  }

  // ---------------------------------------------------------------------------------------------
  // Créneaux
  // ---------------------------------------------------------------------------------------------

  async addSlot(taskId: number, dto: AddSlotDto, user: AuthUser) {
    const { event, task } = await this.loadTaskForWrite(taskId, user);
    this.assertSlotValid(event, task.type, dto, 'Nouveau créneau');

    await this.prismaService.$transaction(async (tx) => {
      const locked = await this.lockEditableEvent(tx, event.id);
      this.assertSlotValid(locked, task.type, dto, 'Nouveau créneau');
      await this.lockTask(tx, taskId);
      const current = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        select: { version: true },
      });
      if (current.version !== dto.version) throw STALE();
      await tx.task_slot.create({
        data: {
          task_id: taskId,
          start: dto.start,
          end: dto.end,
          capacity: dto.capacity,
        },
      });
      await refreshTaskDerived(tx, taskId);
      await this.assertStillPublishable(tx, locked);
    });
    return this.presentOne(taskId);
  }

  async updateSlot(slotId: number, dto: UpdateSlotDto, user: AuthUser) {
    const { event, task } = await this.loadSlotForWrite(slotId, user);

    await this.prismaService.$transaction(async (tx) => {
      const locked = await this.lockEditableEvent(tx, event.id);
      await this.lockTask(tx, task.id);
      await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} FOR UPDATE`;
      const current = await tx.task_slot.findUniqueOrThrow({
        where: { id: slotId },
        select: {
          version: true,
          start: true,
          end: true,
          status: true,
          _count: {
            select: {
              task_assign: { where: SEAT_HOLDING },
              user_apply_task: {
                where: { state: { in: ACTIVE_APPLICATION_STATES } },
              },
              // Place proposée à la liste d'attente : réservée tant que la proposition court
              waitlist_offers: { where: { status: 'pending' } },
            },
          },
        },
      });
      if (current.version !== dto.version) throw STALE();
      const engagedAssignments = await tx.task_assign.count({
        where: {
          slot_id: slotId,
          status: { in: ENGAGED_ASSIGNMENT_STATUSES },
        },
      });
      if (current.status === task_slot_status.cancelled)
        throw conflict(
          'Ce créneau est annulé : il ne peut plus être modifié.',
          'SLOT_CANCELLED',
        );

      const assigned = current._count.task_assign;
      const engaged = engagedAssignments + current._count.user_apply_task;
      if (
        dto.capacity !== undefined &&
        (!Number.isInteger(dto.capacity) || dto.capacity < 1)
      )
        throw new BadRequestException(
          "La capacité doit être d'au moins un bénévole.",
        );
      if (dto.capacity !== undefined && dto.capacity < assigned)
        throw conflict(
          `La capacité ne peut pas être inférieure aux ${assigned} bénévole${assigned > 1 ? 's' : ''} déjà affecté${assigned > 1 ? 's' : ''}.`,
          'CAPACITY_BELOW_ASSIGNED',
          { assigned },
        );
      const offered = current._count.waitlist_offers;
      if (dto.capacity !== undefined && dto.capacity < assigned + offered)
        throw conflict(
          `La capacité ne peut pas être inférieure aux ${assigned + offered} places prises (${assigned} affectée${assigned > 1 ? 's' : ''}, ${offered} proposée${offered > 1 ? 's' : ''} à la liste d'attente).`,
          'CAPACITY_BELOW_RESERVED',
          { assigned, offered },
        );

      const start = dto.start ?? current.start;
      const end = dto.end ?? current.end;
      const timesChanged =
        start.getTime() !== current.start.getTime() ||
        end.getTime() !== current.end.getTime();
      if (timesChanged) {
        if (engaged > 0)
          throw conflict(
            'Des bénévoles sont inscrits ou candidats sur ce créneau : utilisez « Modifier les horaires » pour leur demander une reconfirmation individuelle.',
            'RECONFIRMATION_REQUIRED',
            { participants: engaged },
          );
        this.assertSlotValid(locked, task.type, { start, end }, 'Créneau');
      }

      await tx.task_slot.update({
        where: { id: slotId },
        data: {
          start: dto.start,
          end: dto.end,
          capacity: dto.capacity,
          status: dto.status,
          version: { increment: 1 },
        },
      });
      // Historique (hors brouillon) : horaires sans engagement, fermeture / réouverture
      if (locked.status !== event_status.draft) {
        const base = {
          event_id: event.id,
          slot_id: slotId,
          scope: schedule_change_scope.slot,
          old_start: current.start,
          old_end: current.end,
          new_start: start,
          new_end: end,
          user_id: user.userId,
        };
        if (timesChanged)
          await tx.schedule_change.create({
            data: {
              ...base,
              kind: schedule_change_kind.dates,
              reason: 'Horaires modifiés (aucun bénévole engagé)',
            },
          });
        if (dto.status && dto.status !== current.status)
          await tx.schedule_change.create({
            data: {
              ...base,
              kind:
                dto.status === task_slot_status.closed
                  ? schedule_change_kind.closure
                  : schedule_change_kind.reopening,
              reason:
                dto.status === task_slot_status.closed
                  ? 'Inscriptions fermées (affectations conservées)'
                  : 'Inscriptions rouvertes',
            },
          });
      }
      await refreshTaskDerived(tx, task.id);
      await this.assertStillPublishable(tx, locked);
    });
    return this.presentOne(task.id);
  }

  /** Retrait d'un créneau sans aucune inscription ni candidature (sinon : le fermer). */
  async deleteSlot(slotId: number, version: number, user: AuthUser) {
    const { event, task } = await this.loadSlotForWrite(slotId, user);
    await this.prismaService.$transaction(async (tx) => {
      const locked = await this.lockEditableEvent(tx, event.id);
      await this.lockTask(tx, task.id);
      await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} FOR UPDATE`;
      const current = await tx.task_slot.findUniqueOrThrow({
        where: { id: slotId },
        select: {
          version: true,
          _count: { select: { task_assign: true, user_apply_task: true } },
        },
      });
      if (current.version !== version) throw STALE();
      if (current._count.task_assign > 0 || current._count.user_apply_task > 0)
        throw conflict(
          'Ce créneau a des bénévoles inscrits ou des candidatures : il ne peut pas être supprimé. Fermez-le pour arrêter les inscriptions.',
          'SLOT_HAS_VOLUNTEERS',
        );
      const remaining = await tx.task_slot.count({
        where: { task_id: task.id, id: { not: slotId } },
      });
      if (remaining === 0)
        throw conflict(
          'Une tâche garde au moins un créneau : supprimez la tâche si elle n’est plus utile.',
          'LAST_SLOT',
        );
      await tx.task_slot.delete({ where: { id: slotId } });
      await refreshTaskDerived(tx, task.id);
      await this.assertStillPublishable(tx, locked);
    });
    return this.presentOne(task.id);
  }

  // ---------------------------------------------------------------------------------------------
  // Outils internes
  // ---------------------------------------------------------------------------------------------

  /** Événement modifiable (brouillon, publié, en cours) ; 409 s'il est clôturé ou annulé. */
  private async loadEditableEvent(
    eventId: number,
    db: Tx | PrismaService = this.prismaService,
  ): Promise<EventContext> {
    const event = await db.event.findUnique({
      where: { id: eventId },
      select: { id: true, status: true, start: true, end: true },
    });
    if (!event) throw new NotFoundException('Événement introuvable');
    if (!EDITABLE_EVENT_STATUSES.includes(event.status))
      throw conflict(
        event.status === event_status.cancelled
          ? 'Cet événement est annulé : ses tâches ne sont plus modifiables.'
          : 'Cet événement est clôturé : ses tâches ne sont plus modifiables.',
        'EVENT_LOCKED',
      );
    return event;
  }

  private async loadTaskForWrite(taskId: number, user: AuthUser) {
    const task = await this.prismaService.task.findUnique({
      where: { id: taskId },
      select: { id: true, event_id: true, type: true },
    });
    if (!task) throw new NotFoundException('Tâche introuvable');
    await this.resourceAccess.assertCanManageEvent(
      task.event_id,
      user,
      'tasks',
    );
    const event = await this.loadEditableEvent(task.event_id);
    return { task, event };
  }

  private async loadSlotForWrite(slotId: number, user: AuthUser) {
    const slot = await this.prismaService.task_slot.findUnique({
      where: { id: slotId },
      select: { id: true, task_id: true },
    });
    if (!slot) throw new NotFoundException('Créneau introuvable');
    const { task, event } = await this.loadTaskForWrite(slot.task_id, user);
    return { slot, task, event };
  }

  /**
   * C2 : verrou PARTAGÉ de l'événement en tête de transaction, puis statut et dates relus.
   * Ordre événement → tâche → créneau (report global, annulation et clôture automatique le
   * prennent en exclusif, en tête aussi) : une clôture ou une annulation ne se glisse plus entre
   * le contrôle et l'écriture, et plusieurs écritures de tâches restent parallèles entre elles.
   */
  private async lockEditableEvent(tx: Tx, eventId: number) {
    await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} LOCK IN SHARE MODE`;
    return this.loadEditableEvent(eventId, tx);
  }

  private async lockTask(tx: Tx, taskId: number) {
    await tx.$queryRaw`SELECT id FROM task WHERE id = ${taskId} FOR UPDATE`;
  }

  /**
   * Horaires d'un créneau : ordre, durée maximale, phase de la tâche par rapport à l'événement
   * et, hors brouillon, début dans le futur pour un nouveau créneau ou un horaire modifié.
   */
  private assertSlotValid(
    event: EventContext,
    type: task_type,
    slot: { start: Date; end: Date; capacity?: number },
    label: string,
    { allowPast = false }: { allowPast?: boolean } = {},
  ) {
    if (
      slot.capacity !== undefined &&
      (!Number.isInteger(slot.capacity) || slot.capacity < 1)
    )
      throw new BadRequestException(
        `${label} : la capacité doit être d'au moins un bénévole.`,
      );
    const issue = slotTimingIssue(type, slot, event.start, event.end, label);
    if (issue) throw new BadRequestException(issue);
    if (
      !allowPast &&
      event.status !== event_status.draft &&
      slot.start.getTime() <= Date.now()
    )
      throw new BadRequestException(
        `${label} : il doit commencer dans le futur.`,
      );
  }

  /** Un événement publié ou en cours doit rester publiable (BL-EVT-02) : sinon annulation. */
  private async assertStillPublishable(tx: Tx, event: EventContext) {
    if (event.status === event_status.draft) return;
    const after = await tx.event.findUniqueOrThrow({
      where: { id: event.id },
      select: {
        name: true,
        description: true,
        start: true,
        end: true,
        address: {
          select: {
            city: true,
            postal_code: true,
            country: true,
            street: true,
          },
        },
        task: {
          select: {
            name: true,
            type: true,
            slots: {
              select: { start: true, end: true, capacity: true, status: true },
            },
          },
        },
      },
    });
    const issues = collectPublishIssues(after, new Date(), {
      requireFuture: false,
    });
    if (issues.length > 0)
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: `Modification impossible : l'événement publié deviendrait incomplet. ${issues.join(' ')}`,
        code: 'EVENT_NOT_PUBLISHABLE',
        issues,
      });
  }

  /** Compétences recherchées : uniquement des compétences publiées du catalogue (décision 3c). */
  private async resolveSkills(names: string[]) {
    const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
    if (unique.length === 0) return [];
    const found = await this.prismaService.skill.findMany({
      where: { name: { in: unique }, status: skill_status.approved },
      select: { name: true },
    });
    if (found.length !== unique.length) {
      const known = new Set(found.map((s) => s.name.toLowerCase()));
      const missing = unique.filter((n) => !known.has(n.toLowerCase()));
      throw new BadRequestException(
        `Compétence inconnue ou non publiée au catalogue : ${missing.join(', ')}`,
      );
    }
    return found.map((s) => s.name);
  }
}
