import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  event_status,
  reconfirmation_status,
  schedule_change_kind,
  schedule_change_scope,
  task_slot_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import {
  ACTIVE_PUBLISHED_STATUSES,
  slotTimingIssue,
} from 'src/event/event-rules';
import {
  ACTIVE_APPLICATION_STATES,
  CONFIRMED_ASSIGNMENT_STATUSES,
  ENGAGED_ASSIGNMENT_STATUSES,
} from 'src/task/task-view';
import { refreshTaskDerived } from 'src/task/task-derived';
import {
  ChangeClassification,
  Period,
  classifyChange,
  overlaps,
  samePeriod,
  shiftSlotForReschedule,
} from './schedule-rules';
import {
  CancelSlotDto,
  RescheduleEventDto,
  RescheduleSlotDto,
} from './dto/schedule.dto';
import { formatPeriod } from 'src/mail/templates';
import {
  dismissCancelledReplacementBonuses,
  readCommitted,
} from './transaction';
import {
  describeSlot,
  notify,
  slotContext,
  type NotificationInput,
} from 'src/notification/notify';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

export function conflict(message: string, code: string, extra: object = {}) {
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
    'Ce créneau a été modifié entre-temps par un autre membre de l’équipe : rechargez la page.',
    'STALE_VERSION',
  );

const NAME_SELECT = {
  id: true,
  deleted_at: true,
  profil: { select: { first_name: true, last_name: true }, take: 1 },
} satisfies Prisma.userSelect;

export function displayName(user: {
  id: number;
  deleted_at: Date | null;
  profil: { first_name: string; last_name: string }[];
}) {
  if (user.deleted_at) return 'Compte supprimé';
  const p = user.profil[0];
  return p ? `${p.first_name} ${p.last_name}`.trim() : `Bénévole n°${user.id}`;
}

export interface SlotMove {
  slotId: number;
  taskId: number;
  taskName: string;
  oldStart: Date;
  oldEnd: Date;
  newStart: Date;
  newEnd: Date;
}

export interface AffectedEngagement {
  kind: 'assignment' | 'application';
  id: number;
  userId: number;
  name: string;
  slotId: number;
  taskName: string;
  previousStart: Date;
  previousEnd: Date;
  proposedStart: Date | null;
  proposedEnd: Date | null;
  /** Le nouvel horaire chevauche une autre mission confirmée du bénévole (BL-TASK-02) */
  conflict: boolean;
}

export interface ScheduleImpact {
  dryRun: boolean;
  classification: ChangeClassification;
  slots: SlotMove[];
  affected: AffectedEngagement[];
  assignments: number;
  applications: number;
  conflicts: number;
}

interface Engagement {
  kind: 'assignment' | 'application';
  id: number;
  userId: number;
  name: string;
  slotId: number;
  status: assignment_status | null;
  pending: { id: number; previous_start: Date; previous_end: Date } | null;
}

/**
 * Reports, nouveaux horaires de créneaux et annulation de créneaux (BL-EVT-03, BL-EVT-04, REC-08).
 *
 *  - Modification mineure (aucun engagement concerné) : appliquée et historisée.
 *  - Modification importante : appliquée au créneau, historisée, et chaque affectation ou
 *    candidature en attente reçoit une demande de reconfirmation individuelle. L'affectation
 *    passe `change_pending` et garde sa place ; l'ancien accord n'est jamais reporté sur le
 *    nouvel horaire. `previous_*` conserve le dernier horaire accepté.
 *  - Modification interdite : événement brouillon (édition directe), en cours (dates figées),
 *    terminé ou annulé ; créneau commencé ou annulé.
 *
 * Verrous (ordre unique, anti-interblocage) : événement → tâches → créneaux → affectations /
 * candidatures → (compte, verrou partagé de clé étrangère) → reconfirmations. Le bénévole suit
 * le même ordre : affectation → compte → reconfirmation (ReconfirmationService). Transactions
 * en READ COMMITTED : les lectures faites après les verrous voient l'état validé le plus récent.
 */
@Injectable()
export class ScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Report d'un événement
  // ---------------------------------------------------------------------------------------------

  async rescheduleEvent(
    eventId: number,
    dto: RescheduleEventDto,
    user: AuthUser,
  ): Promise<ScheduleImpact> {
    await this.resourceAccess.assertCanManageEvent(eventId, user);
    const now = new Date();

    if (dto.dryRun) {
      const plan = await this.planEventReschedule(
        this.prisma,
        eventId,
        dto,
        now,
      );
      return this.preview(this.prisma, plan.moves);
    }

    const { impact } = await readCommitted(this.prisma, async (tx) => {
      await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
      const taskIds = await tx.task.findMany({
        where: { event_id: eventId },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      for (const { id } of taskIds)
        await tx.$queryRaw`SELECT id FROM task WHERE id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT s.id FROM task_slot s JOIN task t ON t.id = s.task_id WHERE t.event_id = ${eventId} ORDER BY s.id FOR UPDATE`;

      // Plan recalculé sous verrou : l'état a pu changer depuis l'aperçu
      const plan = await this.planEventReschedule(tx, eventId, dto, now);
      await tx.event.update({
        where: { id: eventId },
        data: { start: dto.start, end: dto.end },
      });
      const eventChange = await tx.schedule_change.create({
        data: {
          event_id: eventId,
          scope: schedule_change_scope.event,
          kind: schedule_change_kind.dates,
          old_start: plan.oldEvent.start,
          old_end: plan.oldEvent.end,
          new_start: dto.start,
          new_end: dto.end,
          reason: dto.reason,
          user_id: user.userId,
        },
      });
      const applied = await this.applyMoves(
        tx,
        eventId,
        plan.moves,
        dto.reason,
        user.userId,
      );
      if (applied.impact.classification === 'important')
        await tx.schedule_change.update({
          where: { id: eventChange.id },
          data: { requires_reconfirmation: true },
        });
      for (const taskId of new Set(plan.moves.map((m) => m.taskId)))
        await refreshTaskDerived(tx, taskId);
      return applied;
    });
    return impact;
  }

  /** Validation et calcul des nouveaux horaires d'un report (lecture seule). */
  private async planEventReschedule(
    db: Db,
    eventId: number,
    dto: RescheduleEventDto,
    now: Date,
  ) {
    const event = await db.event.findUnique({
      where: { id: eventId },
      select: {
        status: true,
        start: true,
        end: true,
        task: {
          select: {
            id: true,
            name: true,
            type: true,
            slots: {
              select: { id: true, start: true, end: true, status: true },
              orderBy: [{ start: 'asc' }, { id: 'asc' }],
            },
          },
        },
      },
    });
    if (!event) throw new NotFoundException('Événement introuvable');
    this.assertReschedulableStatus(event.status);
    if (!event.start || !event.end)
      throw new BadRequestException(
        'Les dates actuelles de l’événement sont incomplètes.',
      );
    const oldEvent: Period = { start: event.start, end: event.end };
    const newEvent: Period = { start: dto.start, end: dto.end };
    if (newEvent.end.getTime() <= newEvent.start.getTime())
      throw new BadRequestException(
        'La fin de l’événement doit être postérieure à son début.',
      );
    if (newEvent.start.getTime() <= now.getTime())
      throw new BadRequestException(
        'Le nouveau début de l’événement doit être dans le futur.',
      );
    if (samePeriod(oldEvent, newEvent))
      throw new BadRequestException(
        'Les nouvelles dates sont identiques aux dates actuelles.',
      );

    const moves: SlotMove[] = [];
    const issues: string[] = [];
    for (const task of event.task) {
      task.slots
        .filter((s) => s.status !== task_slot_status.cancelled)
        .forEach((slot, index) => {
          const label = `Tâche « ${task.name} », créneau ${index + 1}`;
          const next = shiftSlotForReschedule(
            task.type,
            slot,
            oldEvent,
            newEvent,
          );
          const moved = !samePeriod(slot, next);
          if (moved && slot.start.getTime() <= now.getTime())
            throw conflict(
              `${label} : ce créneau a déjà commencé, il ne peut pas être déplacé. Reportez l’événement en conservant ses horaires ou ajustez les créneaux un par un.`,
              'SLOT_ALREADY_STARTED',
            );
          if (moved && next.start.getTime() <= now.getTime())
            issues.push(`${label} : il doit commencer dans le futur.`);
          const timing = slotTimingIssue(
            task.type,
            next,
            newEvent.start,
            newEvent.end,
            label,
          );
          if (timing) issues.push(timing);
          if (moved)
            moves.push({
              slotId: slot.id,
              taskId: task.id,
              taskName: task.name,
              oldStart: slot.start,
              oldEnd: slot.end,
              newStart: next.start,
              newEnd: next.end,
            });
        });
    }
    if (issues.length > 0)
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: `Report impossible : ${issues.join(' ')}`,
        code: 'EVENT_NOT_PUBLISHABLE',
        issues,
      });
    return { oldEvent, moves };
  }

  private assertReschedulableStatus(status: event_status) {
    if (status === event_status.published) return;
    if (status === event_status.draft)
      throw conflict(
        'Un brouillon se modifie directement : aucun bénévole n’est encore engagé.',
        'EVENT_IS_DRAFT',
      );
    if (status === event_status.in_progress)
      throw conflict(
        "Les dates d'un événement en cours ne peuvent plus être modifiées.",
        'EVENT_DATES_LOCKED',
      );
    throw conflict(
      status === event_status.cancelled
        ? 'Un événement annulé ne peut plus être modifié.'
        : 'Un événement clôturé ne peut plus être modifié.',
      'EVENT_LOCKED',
    );
  }

  // ---------------------------------------------------------------------------------------------
  // Nouveaux horaires d'un créneau
  // ---------------------------------------------------------------------------------------------

  async rescheduleSlot(
    slotId: number,
    dto: RescheduleSlotDto,
    user: AuthUser,
  ): Promise<ScheduleImpact> {
    const ctx = await this.loadSlotContext(slotId, user);
    const now = new Date();
    const next: Period = { start: dto.start, end: dto.end };
    const timing = slotTimingIssue(
      ctx.task.type,
      next,
      ctx.event.start,
      ctx.event.end,
      'Créneau',
    );
    if (timing) throw new BadRequestException(timing);
    if (next.start.getTime() <= now.getTime())
      throw new BadRequestException(
        'Créneau : il doit commencer dans le futur.',
      );

    const plan = (slot: {
      start: Date;
      end: Date;
      status: task_slot_status;
      version: number;
    }): SlotMove[] => {
      if (slot.version !== dto.version) throw STALE();
      this.assertSlotChangeable(slot, now);
      if (samePeriod(slot, next))
        throw new BadRequestException(
          'Les nouveaux horaires sont identiques aux horaires actuels.',
        );
      return [
        {
          slotId,
          taskId: ctx.task.id,
          taskName: ctx.task.name,
          oldStart: slot.start,
          oldEnd: slot.end,
          newStart: next.start,
          newEnd: next.end,
        },
      ];
    };

    if (dto.dryRun) {
      const slot = await this.prisma.task_slot.findUniqueOrThrow({
        where: { id: slotId },
        select: { start: true, end: true, status: true, version: true },
      });
      return this.preview(this.prisma, plan(slot));
    }

    const { impact } = await readCommitted(this.prisma, async (tx) => {
      const event = await this.lockSlotEvent(tx, ctx.event.id);
      await tx.$queryRaw`SELECT id FROM task WHERE id = ${ctx.task.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} FOR UPDATE`;
      // Dates de l'événement relues sous verrou (report global validé entre-temps)
      const relocked = slotTimingIssue(
        ctx.task.type,
        next,
        event.start,
        event.end,
        'Créneau',
      );
      if (relocked) throw new BadRequestException(relocked);
      const slot = await tx.task_slot.findUniqueOrThrow({
        where: { id: slotId },
        select: { start: true, end: true, status: true, version: true },
      });
      const applied = await this.applyMoves(
        tx,
        ctx.event.id,
        plan(slot),
        dto.reason,
        user.userId,
      );
      await refreshTaskDerived(tx, ctx.task.id);
      return applied;
    });
    return impact;
  }

  // ---------------------------------------------------------------------------------------------
  // Annulation d'un créneau
  // ---------------------------------------------------------------------------------------------

  /**
   * Annulation d'un créneau à venir : affectations, candidatures et reconfirmations en attente
   * annulées (lignes conservées, motif enregistré), bénévoles informés. Le dernier créneau actif
   * d'une tâche ne s'annule pas : l'événement publié deviendrait incomplet.
   */
  async cancelSlot(
    slotId: number,
    dto: CancelSlotDto,
    user: AuthUser,
  ): Promise<ScheduleImpact> {
    const ctx = await this.loadSlotContext(slotId, user);
    const now = new Date();

    const check = async (db: Db) => {
      const slot = await db.task_slot.findUniqueOrThrow({
        where: { id: slotId },
        select: { start: true, end: true, status: true, version: true },
      });
      if (slot.version !== dto.version) throw STALE();
      this.assertSlotChangeable(slot, now);
      const others = await db.task_slot.count({
        where: {
          task_id: ctx.task.id,
          id: { not: slotId },
          status: { not: task_slot_status.cancelled },
        },
      });
      if (others === 0)
        throw conflict(
          `C’est le dernier créneau actif de la tâche « ${ctx.task.name} » : ajoutez un autre créneau ou annulez l’événement.`,
          'LAST_SLOT',
        );
      return slot;
    };

    const toImpact = (
      engagements: Engagement[],
      slot: Period,
      dryRun: boolean,
    ) =>
      this.buildImpact(
        dryRun,
        [],
        engagements.map((e) => ({
          kind: e.kind,
          id: e.id,
          userId: e.userId,
          name: e.name,
          slotId,
          taskName: ctx.task.name,
          previousStart: e.pending?.previous_start ?? slot.start,
          previousEnd: e.pending?.previous_end ?? slot.end,
          proposedStart: null,
          proposedEnd: null,
          conflict: false,
        })),
      );

    if (dto.dryRun) {
      const slot = await check(this.prisma);
      return toImpact(
        await this.engagementsOf(this.prisma, [slotId]),
        slot,
        true,
      );
    }

    const { impact } = await readCommitted(this.prisma, async (tx) => {
      await this.lockSlotEvent(tx, ctx.event.id);
      await tx.$queryRaw`SELECT id FROM task WHERE id = ${ctx.task.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} FOR UPDATE`;
      const slot = await check(tx);
      await this.lockEngagements(tx, slotId);
      const engagements = await this.engagementsOf(tx, [slotId]);
      const cancelReason = `Créneau annulé : ${dto.reason}`.slice(0, 255);

      await tx.task_assign.updateMany({
        where: {
          slot_id: slotId,
          status: { in: ENGAGED_ASSIGNMENT_STATUSES },
        },
        data: {
          status: assignment_status.cancelled,
          active_slot_id: null,
          cancelled_at: now,
          cancel_reason: cancelReason,
        },
      });
      await dismissCancelledReplacementBonuses(
        tx,
        { slot_id: slotId },
        now,
        cancelReason,
      );
      await tx.user_apply_task.updateMany({
        where: { slot_id: slotId, state: { in: ACTIVE_APPLICATION_STATES } },
        data: {
          state: user_apply_task_state.cancelled,
          active_slot_id: null,
        },
      });
      await tx.waitlist_offer.updateMany({
        where: { slot_id: slotId, status: 'pending' },
        data: { status: 'cancelled', responded_at: now },
      });
      await tx.assignment_reconfirmation.updateMany({
        where: { slot_id: slotId, status: reconfirmation_status.pending },
        data: {
          status: reconfirmation_status.cancelled,
          response_note: cancelReason,
        },
      });
      await tx.task_slot.update({
        where: { id: slotId },
        data: {
          status: task_slot_status.cancelled,
          version: { increment: 1 },
        },
      });
      await tx.schedule_change.create({
        data: {
          event_id: ctx.event.id,
          slot_id: slotId,
          scope: schedule_change_scope.slot,
          kind: schedule_change_kind.cancellation,
          old_start: slot.start,
          old_end: slot.end,
          new_start: slot.start,
          new_end: slot.end,
          reason: dto.reason,
          requires_reconfirmation: false,
          user_id: user.userId,
        },
      });
      await refreshTaskDerived(tx, ctx.task.id);
      const label = await slotContext(tx, slotId);
      if (label)
        await notify(
          tx,
          [...new Set(engagements.map((e) => e.userId))].map((userId) => ({
            userId,
            kind: 'engagement_cancelled' as const,
            title: 'Créneau annulé',
            body: `Ce créneau a été annulé par l’organisateur : ${describeSlot(label)}.`,
            link: '/mes-candidatures',
            resourceType: 'task_slot',
            resourceId: slotId,
            eventId: label.eventId,
            dedupeKey: `slot:${slotId}:cancelled`,
            emailDetails: [`Motif : ${dto.reason}`],
          })),
          user.userId,
        );
      return {
        impact: toImpact(engagements, slot, false),
      };
    });
    return impact;
  }

  // ---------------------------------------------------------------------------------------------
  // Vues organisateur
  // ---------------------------------------------------------------------------------------------

  /** Reconfirmations d'un événement (équipe de l'association) : en attente d'abord. */
  async eventReconfirmations(eventId: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(eventId, user, 'tasks');
    const rows = await this.prisma.assignment_reconfirmation.findMany({
      where: { slot: { task: { event_id: eventId } } },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        status: true,
        assignment_id: true,
        application_id: true,
        previous_start: true,
        previous_end: true,
        proposed_start: true,
        proposed_end: true,
        respond_before: true,
        responded_at: true,
        response_note: true,
        created_at: true,
        slot_id: true,
        slot: { select: { task: { select: { id: true, name: true } } } },
        change: { select: { reason: true } },
        user: { select: NAME_SELECT },
      },
    });
    const items = rows.map((r) => ({
      id: r.id,
      status: r.status,
      kind: r.assignment_id ? 'assignment' : 'application',
      volunteer: { id: r.user.id, name: displayName(r.user) },
      task: r.slot.task,
      slotId: r.slot_id,
      previousStart: r.previous_start,
      previousEnd: r.previous_end,
      proposedStart: r.proposed_start,
      proposedEnd: r.proposed_end,
      respondBefore: r.respond_before,
      respondedAt: r.responded_at,
      note: r.response_note,
      reason: r.change.reason,
      createdAt: r.created_at,
    }));
    items.sort(
      (a, b) =>
        Number(b.status === reconfirmation_status.pending) -
        Number(a.status === reconfirmation_status.pending),
    );
    const summary = Object.fromEntries(
      Object.values(reconfirmation_status).map((s) => [
        s,
        items.filter((i) => i.status === s).length,
      ]),
    ) as Record<reconfirmation_status, number>;
    return { summary, items };
  }

  /** Historique consultable par l'équipe : statuts et changements de dates / horaires. */
  async eventHistory(eventId: number, user: AuthUser) {
    await this.resourceAccess.assertCanManageEvent(eventId, user, 'tasks');
    const [statuses, changes] = await Promise.all([
      this.prisma.event_status_history.findMany({
        where: { event_id: eventId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          from_status: true,
          to_status: true,
          reason: true,
          created_at: true,
          user: { select: NAME_SELECT },
        },
      }),
      this.prisma.schedule_change.findMany({
        where: { event_id: eventId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          scope: true,
          kind: true,
          old_start: true,
          old_end: true,
          new_start: true,
          new_end: true,
          reason: true,
          requires_reconfirmation: true,
          created_at: true,
          slot_id: true,
          slot: { select: { task: { select: { name: true } } } },
          user: { select: NAME_SELECT },
          reconfirmations: { select: { status: true } },
        },
      }),
    ]);
    return {
      statusHistory: statuses.map((s) => ({
        id: s.id,
        from: s.from_status,
        to: s.to_status,
        reason: s.reason,
        at: s.created_at,
        by: s.user ? displayName(s.user) : null,
      })),
      scheduleChanges: changes.map((c) => ({
        id: c.id,
        scope: c.scope,
        kind: c.kind,
        slotId: c.slot_id,
        taskName: c.slot?.task.name ?? null,
        oldStart: c.old_start,
        oldEnd: c.old_end,
        newStart: c.new_start,
        newEnd: c.new_end,
        reason: c.reason,
        requiresReconfirmation: c.requires_reconfirmation,
        at: c.created_at,
        by: c.user ? displayName(c.user) : null,
        reconfirmations: Object.fromEntries(
          Object.values(reconfirmation_status).map((s) => [
            s,
            c.reconfirmations.filter((r) => r.status === s).length,
          ]),
        ),
      })),
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Application des changements
  // ---------------------------------------------------------------------------------------------

  /**
   * Déplace les créneaux, historise chaque changement et crée les reconfirmations. Appelé sous
   * verrou de la tâche et du créneau. Une reconfirmation en attente est remplacée (`superseded`)
   * en conservant l'horaire précédemment accepté ; un retour exact à cet horaire rétablit
   * l'affectation sans nouvelle demande.
   */
  private async applyMoves(
    tx: Tx,
    eventId: number,
    moves: SlotMove[],
    reason: string,
    userId: number,
  ) {
    const reconfirmationIds: number[] = [];
    const requests: {
      id: number;
      userId: number;
      slotId: number;
      previous: Period;
    }[] = [];
    const affected: AffectedEngagement[] = [];
    for (const move of moves) {
      await this.lockEngagements(tx, move.slotId);
      const engagements = await this.engagementsOf(tx, [move.slotId]);
      await tx.task_slot.update({
        where: { id: move.slotId },
        data: {
          start: move.newStart,
          end: move.newEnd,
          version: { increment: 1 },
        },
      });
      const change = await tx.schedule_change.create({
        data: {
          event_id: eventId,
          slot_id: move.slotId,
          scope: schedule_change_scope.slot,
          kind: schedule_change_kind.dates,
          old_start: move.oldStart,
          old_end: move.oldEnd,
          new_start: move.newStart,
          new_end: move.newEnd,
          reason,
          requires_reconfirmation: engagements.length > 0,
          user_id: userId,
        },
      });
      const proposed: Period = { start: move.newStart, end: move.newEnd };
      for (const e of engagements) {
        const previous: Period = e.pending
          ? { start: e.pending.previous_start, end: e.pending.previous_end }
          : { start: move.oldStart, end: move.oldEnd };
        if (e.pending)
          await tx.assignment_reconfirmation.update({
            where: { id: e.pending.id },
            data: { status: reconfirmation_status.superseded },
          });
        if (samePeriod(previous, proposed)) {
          // Retour à l'horaire déjà accepté : aucun nouvel accord n'est nécessaire
          if (
            e.kind === 'assignment' &&
            e.status === assignment_status.change_pending
          )
            await tx.task_assign.update({
              where: { id: e.id },
              data: { status: assignment_status.active },
            });
          continue;
        }
        const created = await tx.assignment_reconfirmation.create({
          data: {
            change_id: change.id,
            assignment_id: e.kind === 'assignment' ? e.id : null,
            application_id: e.kind === 'application' ? e.id : null,
            user_id: e.userId,
            slot_id: move.slotId,
            previous_start: previous.start,
            previous_end: previous.end,
            proposed_start: proposed.start,
            proposed_end: proposed.end,
            respond_before: proposed.start,
          },
          select: { id: true },
        });
        reconfirmationIds.push(created.id);
        requests.push({
          id: created.id,
          userId: e.userId,
          slotId: move.slotId,
          previous,
        });
        if (e.kind === 'assignment' && e.status === assignment_status.active)
          await tx.task_assign.update({
            where: { id: e.id },
            data: { status: assignment_status.change_pending },
          });
        affected.push({
          kind: e.kind,
          id: e.id,
          userId: e.userId,
          name: e.name,
          slotId: move.slotId,
          taskName: move.taskName,
          previousStart: previous.start,
          previousEnd: previous.end,
          proposedStart: proposed.start,
          proposedEnd: proposed.end,
          conflict: false,
        });
      }
    }
    // Bénévoles concernés : nouvel horaire à confirmer (libellé sur l'horaire proposé)
    const notices: NotificationInput[] = [];
    for (const r of requests) {
      const ctx = await slotContext(tx, r.slotId);
      if (ctx)
        notices.push({
          userId: r.userId,
          kind: 'reconfirmation_requested',
          title: 'Changement d’horaire à confirmer',
          body: `Nouvel horaire proposé : ${describeSlot(ctx)}. Confirmez ou refusez avant le début du créneau.`,
          link: '/mes-reconfirmations',
          resourceType: 'reconfirmation',
          resourceId: r.id,
          eventId: ctx.eventId,
          dedupeKey: `reconfirmation:${r.id}:request`,
          emailDetails: [
            `Horaire accepté jusqu’ici : ${formatPeriod(r.previous.start, r.previous.end, ctx.timeZone)}`,
            `Motif : ${reason}`,
            'Sans réponse avant le début du créneau, votre participation sera annulée : votre silence ne vaut pas accord.',
          ],
        });
    }
    await notify(tx, notices, userId);
    // Conflits évalués après déplacement de tous les créneaux (état final de la transaction)
    for (const a of affected)
      a.conflict = await this.hasConflict(
        tx,
        a.userId,
        {
          start: a.proposedStart!,
          end: a.proposedEnd!,
        },
        a.kind === 'assignment' ? a.id : undefined,
      );
    return {
      impact: this.buildImpact(false, moves, affected),
      reconfirmationIds,
    };
  }

  /** Conséquences d'un changement sans écriture (étape de confirmation). */
  private async preview(db: Db, moves: SlotMove[]): Promise<ScheduleImpact> {
    const engagements = await this.engagementsOf(
      db,
      moves.map((m) => m.slotId),
    );
    const moveBySlot = new Map(moves.map((m) => [m.slotId, m]));
    const overrides = new Map(
      moves.map((m) => [m.slotId, { start: m.newStart, end: m.newEnd }]),
    );
    const affected: AffectedEngagement[] = [];
    for (const e of engagements) {
      const move = moveBySlot.get(e.slotId)!;
      const previous: Period = e.pending
        ? { start: e.pending.previous_start, end: e.pending.previous_end }
        : { start: move.oldStart, end: move.oldEnd };
      const proposed: Period = { start: move.newStart, end: move.newEnd };
      if (samePeriod(previous, proposed)) continue;
      affected.push({
        kind: e.kind,
        id: e.id,
        userId: e.userId,
        name: e.name,
        slotId: e.slotId,
        taskName: move.taskName,
        previousStart: previous.start,
        previousEnd: previous.end,
        proposedStart: proposed.start,
        proposedEnd: proposed.end,
        conflict: await this.hasConflict(
          db,
          e.userId,
          proposed,
          e.kind === 'assignment' ? e.id : undefined,
          overrides,
        ),
      });
    }
    return this.buildImpact(true, moves, affected);
  }

  private buildImpact(
    dryRun: boolean,
    slots: SlotMove[],
    affected: AffectedEngagement[],
  ): ScheduleImpact {
    return {
      dryRun,
      classification: classifyChange(affected.length),
      slots,
      affected,
      assignments: affected.filter((a) => a.kind === 'assignment').length,
      applications: affected.filter((a) => a.kind === 'application').length,
      conflicts: affected.filter((a) => a.conflict).length,
    };
  }

  /** Verrouille les engagements d'un créneau (après le créneau, avant les reconfirmations). */
  private async lockEngagements(tx: Tx, slotId: number) {
    await tx.$queryRaw`SELECT id FROM task_assign WHERE slot_id = ${slotId} AND status IN ('active', 'change_pending', 'cancellation_requested') ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM user_apply_task WHERE slot_id = ${slotId} AND state IN ('accept', 'in_progress') ORDER BY id FOR UPDATE`;
  }

  /**
   * Engagements concernés par un changement d'horaire : affectations à venir (active,
   * change_pending, cancellation_requested) et candidatures en attente de décision. Une
   * candidature `accept` suit son affectation.
   */
  private async engagementsOf(
    db: Db,
    slotIds: number[],
  ): Promise<Engagement[]> {
    if (slotIds.length === 0) return [];
    const pendingSelect = {
      where: { status: reconfirmation_status.pending },
      select: { id: true, previous_start: true, previous_end: true },
      take: 1,
    } as const;
    const [assignments, applications] = await Promise.all([
      db.task_assign.findMany({
        where: {
          slot_id: { in: slotIds },
          status: { in: ENGAGED_ASSIGNMENT_STATUSES },
        },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          slot_id: true,
          status: true,
          user: { select: NAME_SELECT },
          reconfirmations: pendingSelect,
        },
      }),
      db.user_apply_task.findMany({
        where: {
          slot_id: { in: slotIds },
          state: user_apply_task_state.in_progress,
        },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          slot_id: true,
          user: { select: NAME_SELECT },
          reconfirmations: pendingSelect,
        },
      }),
    ]);
    return [
      ...assignments.map((a) => ({
        kind: 'assignment' as const,
        id: a.id,
        userId: a.user.id,
        name: displayName(a.user),
        slotId: a.slot_id!,
        status: a.status,
        pending: a.reconfirmations[0] ?? null,
      })),
      ...applications.map((a) => ({
        kind: 'application' as const,
        id: a.id,
        userId: a.user.id,
        name: displayName(a.user),
        slotId: a.slot_id!,
        status: null,
        pending: a.reconfirmations[0] ?? null,
      })),
    ];
  }

  /**
   * Le bénévole a-t-il une autre mission confirmée qui chevauche `period` (BL-TASK-02, tous
   * événements confondus) ? `overrides` : horaires futurs de créneaux (aperçu d'un report).
   */
  async hasConflict(
    db: Db,
    userId: number,
    period: Period,
    excludeAssignmentId?: number,
    overrides?: Map<number, Period>,
  ): Promise<boolean> {
    const others = await db.task_assign.findMany({
      where: {
        user_id: userId,
        status: { in: CONFIRMED_ASSIGNMENT_STATUSES },
        id: excludeAssignmentId ? { not: excludeAssignmentId } : undefined,
        slot: { status: { not: task_slot_status.cancelled } },
      },
      select: { slot: { select: { id: true, start: true, end: true } } },
    });
    return others.some(({ slot }) => {
      if (!slot) return false;
      return overlaps(overrides?.get(slot.id) ?? slot, period);
    });
  }

  /** Droits, statut de l'événement et contexte d'un créneau à modifier. */
  private async loadSlotContext(slotId: number, user: AuthUser) {
    const slot = await this.prisma.task_slot.findUnique({
      where: { id: slotId },
      select: {
        id: true,
        task: {
          select: {
            id: true,
            name: true,
            type: true,
            event: {
              select: { id: true, status: true, start: true, end: true },
            },
          },
        },
      },
    });
    if (!slot) throw new NotFoundException('Créneau introuvable');
    const { event, ...task } = slot.task;
    await this.resourceAccess.assertCanManageEvent(event.id, user, 'tasks');
    this.assertSlotEventOpen(event.status);
    return {
      event,
      task: task,
    };
  }

  private assertSlotEventOpen(status: event_status) {
    if (status === event_status.draft)
      throw conflict(
        'Un brouillon se modifie directement : aucun bénévole n’est encore engagé.',
        'EVENT_IS_DRAFT',
      );
    if (!ACTIVE_PUBLISHED_STATUSES.includes(status))
      throw conflict(
        status === event_status.cancelled
          ? 'Cet événement est annulé : ses créneaux ne sont plus modifiables.'
          : 'Cet événement est clôturé : ses créneaux ne sont plus modifiables.',
        'EVENT_LOCKED',
      );
  }

  /**
   * C2 : verrou PARTAGÉ de l'événement en tête de transaction (ordre événement → tâche →
   * créneau, comme le report global, l'annulation et la clôture automatique qui le prennent en
   * exclusif), puis statut et dates relus sous verrou. Une clôture ou une annulation ne peut
   * donc plus se glisser entre le contrôle et l'écriture d'un créneau.
   */
  private async lockSlotEvent(tx: Db, eventId: number) {
    await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} LOCK IN SHARE MODE`;
    const event = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { id: true, status: true, start: true, end: true },
    });
    this.assertSlotEventOpen(event.status);
    return event;
  }

  private assertSlotChangeable(
    slot: { start: Date; status: task_slot_status },
    now: Date,
  ) {
    if (slot.status === task_slot_status.cancelled)
      throw conflict('Ce créneau est déjà annulé.', 'SLOT_CANCELLED');
    if (slot.start.getTime() <= now.getTime())
      throw conflict(
        'Ce créneau a déjà commencé : il ne peut plus être modifié ni annulé.',
        'SLOT_ALREADY_STARTED',
      );
  }
}
