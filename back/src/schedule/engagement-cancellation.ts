import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  reconfirmation_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';
import {
  ACTIVE_APPLICATION_STATES,
  ENGAGED_ASSIGNMENT_STATUSES,
} from 'src/task/task-view';
import { dismissCancelledReplacementBonuses } from './replacement-bonus';

/**
 * Périmètre d'une annulation d'engagements :
 * - `event` : annulation de l'événement. Affectations des créneaux non terminés (ou sans
 *   créneau), toutes les candidatures actives, propositions et reconfirmations de l'événement.
 * - `slot` : annulation d'un créneau. Tous ses engagements.
 * - `volunteer` : exclusion d'un bénévole d'un événement. Ses affectations sur un créneau non
 *   terminé, ses candidatures actives, leurs propositions et leurs reconfirmations.
 */
export type EngagementScope =
  | { kind: 'event'; eventId: number }
  | { kind: 'slot'; slotId: number }
  | { kind: 'volunteer'; eventId: number; userId: number };

export interface CancelEngagementsOptions {
  /** Motif aussi écrit dans `response_note` des reconfirmations (défaut : oui). */
  noteReconfirmations?: boolean;
}

export interface CancelledEngagements {
  assignments: number;
  applications: number;
  reconfirmations: number;
  /** Comptes dont une affectation ou une candidature À UN CRÉNEAU a été annulée. */
  userIds: number[];
}

function assignmentWhere(
  scope: EngagementScope,
  now: Date,
): Prisma.task_assignWhereInput {
  const engaged = { status: { in: ENGAGED_ASSIGNMENT_STATUSES } };
  switch (scope.kind) {
    case 'event':
      // Créneaux terminés : mission réalisée, validée au lot présence
      return {
        ...engaged,
        task: { event_id: scope.eventId },
        OR: [{ slot_id: null }, { slot: { end: { gt: now } } }],
      };
    case 'slot':
      return { ...engaged, slot_id: scope.slotId };
    case 'volunteer':
      return {
        ...engaged,
        user_id: scope.userId,
        task: { event_id: scope.eventId },
        slot: { end: { gt: now } },
      };
  }
}

function applicationWhere(
  scope: EngagementScope,
): Prisma.user_apply_taskWhereInput {
  const active = { state: { in: ACTIVE_APPLICATION_STATES } };
  switch (scope.kind) {
    case 'event':
      return { ...active, task: { event_id: scope.eventId } };
    case 'slot':
      return { ...active, slot_id: scope.slotId };
    case 'volunteer':
      return {
        ...active,
        user_id: scope.userId,
        task: { event_id: scope.eventId },
      };
  }
}

/**
 * Annule les engagements d'un périmètre dans la transaction de l'appelant : affectations
 * (places libérées), bonus de remplacement en attente, candidatures actives, propositions de
 * place et reconfirmations en attente. Historiques conservés (statuts seuls).
 *
 * Préconditions (C2) : READ COMMITTED et verrous déjà pris par l'appelant, au minimum les
 * tâches concernées en FOR UPDATE ; aucune transaction ouverte ici. Les écritures concurrentes
 * sur ces engagements prennent d'abord le verrou de la tâche : l'ordre des écritures ci-dessous
 * n'introduit donc aucun interblocage.
 *
 * `reason` : `cancel_reason` des affectations (255 caractères), note des bonus écartés et, sauf
 * `noteReconfirmations: false`, `response_note` des reconfirmations.
 * Notifications, historiques propres et compteurs restent à la charge de l'appelant.
 */
export async function cancelEngagements(
  tx: Prisma.TransactionClient,
  scope: EngagementScope,
  reason: string,
  now: Date,
  { noteReconfirmations = true }: CancelEngagementsOptions = {},
): Promise<CancelledEngagements> {
  const assignWhere = assignmentWhere(scope, now);
  const appWhere = applicationWhere(scope);
  const engaged = await tx.task_assign.findMany({
    where: assignWhere,
    select: { id: true, user_id: true, slot_id: true },
  });
  const applicants = await tx.user_apply_task.findMany({
    where: appWhere,
    select: { id: true, user_id: true, slot_id: true },
  });

  const assignments = await tx.task_assign.updateMany({
    where: assignWhere,
    data: {
      status: assignment_status.cancelled,
      active_slot_id: null,
      cancelled_at: now,
      cancel_reason: reason.slice(0, 255),
    },
  });
  await dismissCancelledReplacementBonuses(
    tx,
    scope.kind === 'event'
      ? { task: { event_id: scope.eventId } }
      : scope.kind === 'slot'
        ? { slot_id: scope.slotId }
        : { id: { in: engaged.map((a) => a.id) } },
    now,
    reason,
  );

  const applicationIds = applicants.map((a) => a.id);
  const applications = await tx.user_apply_task.updateMany({
    where: appWhere,
    data: { state: user_apply_task_state.cancelled, active_slot_id: null },
  });
  await tx.waitlist_offer.updateMany({
    where: {
      status: 'pending',
      ...(scope.kind === 'event'
        ? { slot: { task: { event_id: scope.eventId } } }
        : scope.kind === 'slot'
          ? { slot_id: scope.slotId }
          : { application_id: { in: applicationIds } }),
    },
    data: { status: 'cancelled', responded_at: now },
  });

  const reconfirmations = await tx.assignment_reconfirmation.updateMany({
    where: {
      status: reconfirmation_status.pending,
      ...(scope.kind === 'event'
        ? { slot: { task: { event_id: scope.eventId } } }
        : scope.kind === 'slot'
          ? { slot_id: scope.slotId }
          : // Exclusion : reconfirmations des affectations ET des candidatures annulées
            {
              OR: [
                { assignment_id: { in: engaged.map((a) => a.id) } },
                { application_id: { in: applicationIds } },
              ],
            }),
    },
    data: {
      status: reconfirmation_status.cancelled,
      ...(noteReconfirmations ? { response_note: reason.slice(0, 255) } : {}),
    },
  });

  const userIds = new Set<number>();
  for (const e of [...engaged, ...applicants])
    if (e.slot_id !== null) userIds.add(e.user_id);
  return {
    assignments: assignments.count,
    applications: applications.count,
    reconfirmations: reconfirmations.count,
    userIds: [...userIds],
  };
}
