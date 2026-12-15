import { NotFoundException } from '@nestjs/common';
import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  organization_status,
  task_slot_status,
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import { LISTED_EVENT_STATUSES } from 'src/event/event-rules';
import {
  CONFIRMED_ASSIGNMENT_STATUSES,
  SEAT_HOLDING,
} from 'src/task/task-view';
import { conflict } from 'src/utils/http-errors';
import { freeSeats } from './application-rules';

/**
 * Verrous et contrôles partagés par les candidatures, la liste d'attente et les désistements
 * (lot 4a). Ordre des verrous (lot 3, C2) : tâche (partagé) → créneau → candidature /
 * affectation → compte du bénévole → proposition / reconfirmation. Les fonctions qui écrivent
 * ou verrouillent reçoivent la transaction de l'appelant.
 */
export type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

/** Candidature encore « active » sur un créneau (au plus une par bénévole, unicité en base). */
export const LIVE_APPLICATION_STATES: user_apply_task_state[] = [
  user_apply_task_state.in_progress,
  user_apply_task_state.waitlisted,
  user_apply_task_state.accept,
];

export const SLOT_CONTEXT = {
  id: true,
  start: true,
  end: true,
  capacity: true,
  status: true,
  task: {
    select: {
      id: true,
      name: true,
      event: {
        select: {
          id: true,
          name: true,
          status: true,
          demo_key: true,
          timezone: true,
          organization: { select: { status: true } },
        },
      },
    },
  },
} satisfies Prisma.task_slotSelect;

export type SlotContext = Prisma.task_slotGetPayload<{
  select: typeof SLOT_CONTEXT;
}>;

export const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' &&
  e !== null &&
  (e as { code?: string }).code === 'P2002';

export async function loadSlot(slotId: number, db: Db) {
  const slot = await db.task_slot.findUnique({
    where: { id: slotId },
    select: SLOT_CONTEXT,
  });
  if (!slot) throw new NotFoundException('Créneau introuvable');
  return slot;
}

export function assertSlotActive(slot: SlotContext) {
  const { event } = slot.task;
  if (
    event.demo_key ||
    !LISTED_EVENT_STATUSES.includes(event.status) ||
    (event.organization &&
      event.organization.status !== organization_status.active)
  )
    throw conflict(
      'Cet événement n’accepte pas de candidatures.',
      'EVENT_NOT_OPEN',
    );
  if (slot.status === task_slot_status.cancelled)
    throw conflict('Ce créneau est annulé.', 'SLOT_CANCELLED');
  if (slot.start.getTime() <= Date.now())
    throw conflict('Ce créneau a déjà commencé.', 'SLOT_STARTED');
}

/** Candidature : événement ouvert, créneau ouvert (non fermé) et à venir (BL-CAND-01). */
export function assertOpenForApplications(slot: SlotContext) {
  assertSlotActive(slot);
  if (slot.status === task_slot_status.closed)
    throw conflict(
      'Les inscriptions sont fermées sur ce créneau.',
      'SLOT_CLOSED',
    );
}

/** Ordre lot 3 : tâche (partagé) → créneau (partagé ou exclusif). */
export async function lockSlot(
  tx: Tx,
  taskId: number,
  slotId: number,
  mode: 'share' | 'update',
) {
  await tx.$queryRaw`SELECT id FROM task WHERE id = ${taskId} LOCK IN SHARE MODE`;
  if (mode === 'update')
    await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} FOR UPDATE`;
  else
    await tx.$queryRaw`SELECT id FROM task_slot WHERE id = ${slotId} LOCK IN SHARE MODE`;
}

export async function lockUser(tx: Tx, userId: number) {
  await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
}

export async function seats(db: Db, slotId: number, capacity: number) {
  const [held, offered] = await Promise.all([
    db.task_assign.count({ where: { slot_id: slotId, ...SEAT_HOLDING } }),
    db.waitlist_offer.count({
      where: { slot_id: slotId, status: waitlist_offer_status.pending },
    }),
  ]);
  return { held, offered, free: freeSeats(capacity, held, offered) };
}

export async function assertNoDuplicate(
  tx: Tx,
  slotId: number,
  userId: number,
) {
  const [application, assignment] = await Promise.all([
    tx.user_apply_task.findFirst({
      where: {
        slot_id: slotId,
        user_id: userId,
        state: { in: LIVE_APPLICATION_STATES },
      },
      select: { state: true },
    }),
    tx.task_assign.findFirst({
      where: {
        slot_id: slotId,
        user_id: userId,
        status: { not: assignment_status.cancelled },
      },
      select: { id: true },
    }),
  ]);
  if (assignment)
    throw conflict('Vous êtes déjà affecté à ce créneau.', 'ALREADY_ASSIGNED');
  if (application)
    throw conflict(
      application.state === user_apply_task_state.waitlisted
        ? 'Vous êtes déjà en liste d’attente sur ce créneau.'
        : 'Vous avez déjà une candidature active sur ce créneau.',
      'ALREADY_APPLIED',
    );
}

/** Aucune mission confirmée qui chevauche ce créneau (BL-TASK-02, tous événements). */
export async function assertNoOverlap(
  tx: Tx,
  userId: number,
  slot: { id: number; start: Date; end: Date },
  forOrganizer = false,
) {
  const other = await tx.task_assign.findFirst({
    where: {
      user_id: userId,
      status: { in: CONFIRMED_ASSIGNMENT_STATUSES },
      slot: {
        id: { not: slot.id },
        status: { not: task_slot_status.cancelled },
        start: { lt: slot.end },
        end: { gt: slot.start },
      },
    },
    select: {
      task: { select: { name: true, event: { select: { name: true } } } },
    },
  });
  if (other)
    throw conflict(
      `Ce créneau chevauche ${forOrganizer ? 'une mission confirmée du bénévole' : 'votre mission'} « ${other.task.name} » (${other.task.event.name ?? 'autre événement'}).`,
      'SCHEDULE_OVERLAP',
    );
}
