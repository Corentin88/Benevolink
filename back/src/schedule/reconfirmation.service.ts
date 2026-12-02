import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  reconfirmation_status,
  task_slot_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { ACTIVE_PUBLISHED_STATUSES } from 'src/event/event-rules';
import { ENGAGED_ASSIGNMENT_STATUSES } from 'src/task/task-view';
import { ScheduleService } from './schedule.service';
import { conflict } from 'src/utils/http-errors';
import { dismissCancelledReplacementBonuses } from './replacement-bonus';
import { readCommitted } from 'src/utils/transactions';
import {
  describeSlot,
  eventTeam,
  notify,
  slotContext,
} from 'src/notification/notify';

type Tx = Prisma.TransactionClient;

interface EngagementRef {
  assignment_id: number | null;
  application_id: number | null;
  slot: { id: number; task_id: number };
}

const REFUSED_REASON = 'Nouvel horaire refusé par le bénévole';
const EXPIRED_REASON = 'Nouvel horaire non confirmé avant le début du créneau';

const VOLUNTEER_SELECT = {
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
  change: { select: { reason: true } },
  slot: {
    select: {
      id: true,
      task: {
        select: {
          id: true,
          name: true,
          event: {
            select: { id: true, name: true, timezone: true, status: true },
          },
        },
      },
    },
  },
} satisfies Prisma.assignment_reconfirmationSelect;

type VolunteerRow = Prisma.assignment_reconfirmationGetPayload<{
  select: typeof VOLUNTEER_SELECT;
}>;

/**
 * Réponses des bénévoles aux changements d'horaires (BL-EVT-03, BL-CAND-04, REC-08).
 *
 *  - Accepter : l'affectation redevient `active` sur le nouvel horaire, après contrôle des
 *    chevauchements avec ses autres missions confirmées (BL-TASK-02), sous verrou du compte :
 *    deux acceptations simultanées incompatibles sont sérialisées et la seconde est refusée.
 *  - Refuser : l'ancien horaire n'existe plus, l'affectation est annulée (motif conservé), la
 *    place est libérée et l'organisateur voit le refus [PROPOSÉ V1].
 *  - Sans réponse au début du créneau : demande `expired`, engagement annulé. Le silence ne
 *    vaut jamais accord.
 */
@Injectable()
export class ReconfirmationService {
  private readonly logger = new Logger(ReconfirmationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly schedule: ScheduleService,
  ) {}

  /** Demandes du bénévole connecté : en attente d'abord, puis historique. */
  async mine(user: AuthUser) {
    const rows = await this.prisma.assignment_reconfirmation.findMany({
      where: {
        user_id: user.userId,
        status: { not: reconfirmation_status.superseded },
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 100,
      select: VOLUNTEER_SELECT,
    });
    const items = await Promise.all(
      rows.map(async (row) => ({
        ...this.present(row),
        conflict:
          row.status === reconfirmation_status.pending && row.assignment_id
            ? await this.schedule.hasConflict(
                this.prisma,
                user.userId,
                { start: row.proposed_start, end: row.proposed_end },
                row.assignment_id,
              )
            : false,
      })),
    );
    items.sort(
      (a, b) =>
        Number(b.status === reconfirmation_status.pending) -
        Number(a.status === reconfirmation_status.pending),
    );
    return items;
  }

  async accept(id: number, user: AuthUser) {
    const head = await this.head(id, user);
    const now = new Date();
    await readCommitted(this.prisma, async (tx) => {
      const row = await this.lockForAnswer(tx, head, user);
      if (row.status === reconfirmation_status.accepted) return; // idempotent
      this.assertOpen(row, now);

      if (row.assignment_id) {
        const proposed = { start: row.proposed_start, end: row.proposed_end };
        const others = await tx.task_assign.findMany({
          where: {
            user_id: user.userId,
            id: { not: row.assignment_id },
            status: {
              in: [
                assignment_status.active,
                assignment_status.cancellation_requested,
              ],
            },
            slot: {
              status: { not: task_slot_status.cancelled },
              start: { lt: proposed.end },
              end: { gt: proposed.start },
            },
          },
          select: {
            task: {
              select: { name: true, event: { select: { name: true } } },
            },
          },
          take: 1,
        });
        if (others.length > 0)
          throw conflict(
            `Ce nouvel horaire chevauche votre mission « ${others[0].task.name} » (${others[0].task.event.name ?? 'autre événement'}). Refusez-le ou libérez d’abord l’autre mission.`,
            'SCHEDULE_OVERLAP',
          );
      }

      await tx.assignment_reconfirmation.update({
        where: { id },
        data: { status: reconfirmation_status.accepted, responded_at: now },
      });
      if (row.assignment_id)
        await tx.task_assign.updateMany({
          where: {
            id: row.assignment_id,
            status: assignment_status.change_pending,
          },
          data: { status: assignment_status.active },
        });
      await this.notifyAnswer(tx, head, true, user);
    });
    return this.one(id);
  }

  async refuse(id: number, note: string | undefined, user: AuthUser) {
    const head = await this.head(id, user);
    const now = new Date();
    await readCommitted(this.prisma, async (tx) => {
      const row = await this.lockForAnswer(tx, head, user);
      if (row.status === reconfirmation_status.refused) return; // idempotent
      this.assertOpen(row, now);
      await tx.assignment_reconfirmation.update({
        where: { id },
        data: {
          status: reconfirmation_status.refused,
          responded_at: now,
          response_note: note || null,
        },
      });
      await this.releaseEngagement(tx, row, now, REFUSED_REASON);
      await this.notifyAnswer(tx, head, false, user);
    });
    return this.one(id);
  }

  /** Réponse du bénévole communiquée à l'équipe (dans la transaction de la réponse). */
  private async notifyAnswer(
    tx: Tx,
    head: { id: number; slot: { id: number } },
    accepted: boolean,
    user: AuthUser,
  ) {
    const ctx = await slotContext(tx, head.slot.id);
    if (!ctx) return;
    await notify(
      tx,
      (await eventTeam(tx, ctx.eventId, { delegates: true })).map((userId) => ({
        userId,
        kind: 'reconfirmation_answered' as const,
        title: accepted
          ? 'Nouvel horaire accepté'
          : 'Nouvel horaire refusé : place libérée',
        body: `Réponse d’un bénévole au changement d’horaire : ${describeSlot(ctx)}.`,
        link: `/event/${ctx.eventId}/taches`,
        resourceType: 'reconfirmation',
        resourceId: head.id,
        eventId: ctx.eventId,
        dedupeKey: `reconfirmation:${head.id}:answer`,
      })),
      user.userId,
    );
  }

  /**
   * Expiration des demandes sans réponse au début du créneau (exécutée chaque minute par
   * EventLifecycleService). Renvoie le nombre de demandes expirées.
   */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.prisma.assignment_reconfirmation.findMany({
      where: {
        status: reconfirmation_status.pending,
        respond_before: { lte: now },
      },
      select: {
        id: true,
        assignment_id: true,
        application_id: true,
        slot: { select: { id: true, task_id: true } },
      },
      take: 500,
    });
    let expired = 0;
    for (const item of due) {
      const done = await readCommitted(this.prisma, async (tx) => {
        await this.lockEngagement(tx, item);
        const { count } = await tx.assignment_reconfirmation.updateMany({
          where: { id: item.id, status: reconfirmation_status.pending },
          data: { status: reconfirmation_status.expired },
        });
        if (count === 0) return false; // réponse ou remplacement concurrent
        await this.releaseEngagement(tx, item, now, EXPIRED_REASON);
        return true;
      });
      if (done) expired++;
    }
    if (expired > 0)
      this.logger.log(`${expired} reconfirmation(s) expirée(s) sans réponse`);
    return expired;
  }

  // ---------------------------------------------------------------------------------------------

  private async head(id: number, user: AuthUser) {
    const head = await this.prisma.assignment_reconfirmation.findUnique({
      where: { id },
      select: {
        id: true,
        user_id: true,
        assignment_id: true,
        application_id: true,
        slot: { select: { id: true, task_id: true } },
      },
    });
    // Une demande d'un autre bénévole est introuvable (aucune fuite d'existence)
    if (!head || head.user_id !== user.userId)
      throw new NotFoundException('Demande de reconfirmation introuvable');
    return head;
  }

  /**
   * Ordre des verrous identique à celui de l'organisateur (ScheduleService) : tâche → créneau
   * (partagés) → engagement → compte → reconfirmation. Aucun cycle, donc aucun interblocage.
   * Le verrou du compte sérialise les acceptations d'un même bénévole (chevauchements).
   */
  private async lockForAnswer(
    tx: Tx,
    head: EngagementRef & { id: number },
    user: AuthUser,
  ) {
    await this.lockEngagement(tx, head);
    await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${user.userId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM assignment_reconfirmation WHERE id = ${head.id} FOR UPDATE`;
    return tx.assignment_reconfirmation.findUniqueOrThrow({
      where: { id: head.id },
      select: {
        id: true,
        status: true,
        assignment_id: true,
        application_id: true,
        proposed_start: true,
        proposed_end: true,
        respond_before: true,
        slot: {
          select: {
            status: true,
            task: { select: { event: { select: { status: true } } } },
          },
        },
      },
    });
  }

  /**
   * Sous MariaDB, modifier une demande ou une affectation contrôle ses clés étrangères et pose un
   * verrou partagé sur la tâche et le créneau : on les prend d'abord, dans l'ordre de
   * l'organisateur (qui les verrouille en exclusif avant les engagements).
   */
  private async lockEngagement(tx: Tx, item: EngagementRef) {
    await tx.$queryRaw`SELECT id FROM task WHERE id = ${item.slot.task_id} LOCK IN SHARE MODE`;
    await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${item.slot.id} LOCK IN SHARE MODE`;
    if (item.assignment_id)
      await tx.$queryRaw`SELECT id FROM task_assign WHERE id = ${item.assignment_id} FOR UPDATE`;
    if (item.application_id)
      await tx.$queryRaw`SELECT id FROM user_apply_task WHERE id = ${item.application_id} FOR UPDATE`;
  }

  private assertOpen(
    row: {
      status: reconfirmation_status;
      respond_before: Date;
      slot: {
        status: task_slot_status;
        task: { event: { status: (typeof ACTIVE_PUBLISHED_STATUSES)[number] } };
      };
    },
    now: Date,
  ) {
    const closed: Partial<Record<reconfirmation_status, string>> = {
      accepted: 'Vous avez déjà accepté ce nouvel horaire.',
      refused: 'Vous avez déjà refusé ce nouvel horaire.',
      expired: 'Le délai de réponse est dépassé : le créneau a commencé.',
      superseded:
        'Cet horaire a de nouveau été modifié : répondez à la demande la plus récente.',
      cancelled: 'Ce créneau ou cet événement a été annulé.',
    };
    if (row.status !== reconfirmation_status.pending)
      throw conflict(
        closed[row.status] ?? 'Cette demande est close.',
        row.status === reconfirmation_status.expired
          ? 'RECONFIRMATION_EXPIRED'
          : 'RECONFIRMATION_CLOSED',
        { status: row.status },
      );
    if (row.respond_before.getTime() <= now.getTime())
      throw conflict(
        'Le délai de réponse est dépassé : le créneau a commencé.',
        'RECONFIRMATION_EXPIRED',
      );
    if (
      row.slot.status === task_slot_status.cancelled ||
      !ACTIVE_PUBLISHED_STATUSES.includes(row.slot.task.event.status)
    )
      throw conflict(
        'Ce créneau ou cet événement n’est plus actif.',
        'RECONFIRMATION_CLOSED',
      );
  }

  /** Annule l'engagement visé (place libérée, ligne et motif conservés). */
  private async releaseEngagement(
    tx: Tx,
    item: { assignment_id: number | null; application_id: number | null },
    now: Date,
    reason: string,
  ) {
    if (item.assignment_id)
      await tx.task_assign.updateMany({
        where: {
          id: item.assignment_id,
          status: { in: ENGAGED_ASSIGNMENT_STATUSES },
        },
        data: {
          status: assignment_status.cancelled,
          active_slot_id: null,
          cancelled_at: now,
          cancel_reason: reason,
        },
      });
    if (item.assignment_id)
      await dismissCancelledReplacementBonuses(
        tx,
        { id: item.assignment_id },
        now,
        reason,
      );
    if (item.application_id)
      await tx.user_apply_task.updateMany({
        where: {
          id: item.application_id,
          state: user_apply_task_state.in_progress,
        },
        data: { state: user_apply_task_state.cancelled, active_slot_id: null },
      });
  }

  private async one(id: number) {
    const row = await this.prisma.assignment_reconfirmation.findUniqueOrThrow({
      where: { id },
      select: VOLUNTEER_SELECT,
    });
    return { ...this.present(row), conflict: false };
  }

  private present(row: VolunteerRow) {
    const { task } = row.slot;
    return {
      id: row.id,
      status: row.status,
      kind: row.assignment_id ? 'assignment' : 'application',
      event: {
        id: task.event.id,
        name: task.event.name,
        timezone: task.event.timezone,
      },
      task: { id: task.id, name: task.name },
      slotId: row.slot.id,
      previousStart: row.previous_start,
      previousEnd: row.previous_end,
      proposedStart: row.proposed_start,
      proposedEnd: row.proposed_end,
      respondBefore: row.respond_before,
      respondedAt: row.responded_at,
      note: row.response_note,
      reason: row.change.reason,
      createdAt: row.created_at,
    };
  }
}
