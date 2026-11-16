import type { Prisma } from 'prisma/generated/prisma/client';
import {
  task_slot_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';

/** Candidatures encore actives (ni refusées ni annulées). */
export const ACTIVE_APPLICATION_STATES: user_apply_task_state[] = [
  user_apply_task_state.accept,
  user_apply_task_state.in_progress,
];

/** Créneau tel que lu pour l'affichage : affectations comptées, jamais listées. */
export const SLOT_SELECT = {
  id: true,
  start: true,
  end: true,
  capacity: true,
  status: true,
  version: true,
  _count: { select: { task_assign: true } },
} satisfies Prisma.task_slotSelect;

/**
 * Tâche telle que renvoyée par l'API (fiche événement, listes, gestion) : créneaux triés,
 * catégories recherchées, nombre d'inscrits. L'ancien JSON `slot_task` n'est plus exposé.
 */
export const TASK_INCLUDE = {
  include: {
    _count: { select: { task_assign: true } },
    slots: {
      select: SLOT_SELECT,
      orderBy: [{ start: 'asc' }, { id: 'asc' }],
    },
    task_skill_category: { select: { skill_CATEGORY_NAME: true } },
  },
  omit: {
    event_id: true,
    created_at: true,
    updated_at: true,
    slot_task: true,
  },
} satisfies Prisma.taskFindManyArgs;

/** Disponibilité affichée d'un créneau. */
export type SlotAvailability =
  | 'open'
  | 'full'
  | 'closed'
  | 'cancelled'
  | 'past';

export function slotAvailability(
  slot: { status: task_slot_status; capacity: number; end: Date },
  assigned: number,
  now: Date,
): SlotAvailability {
  if (slot.status === task_slot_status.cancelled) return 'cancelled';
  if (slot.status === task_slot_status.closed) return 'closed';
  if (slot.end.getTime() <= now.getTime()) return 'past';
  if (assigned >= slot.capacity) return 'full';
  return 'open';
}

type RawSlot = {
  status: task_slot_status;
  capacity: number;
  end: Date;
  _count: { task_assign: number };
};
type RawTask = {
  slots: RawSlot[];
  task_skill_category: { skill_CATEGORY_NAME: string }[];
};

/** Ajoute places restantes et disponibilité à chaque créneau, aplatit les catégories. */
export function presentTask<T extends RawTask>(task: T, now = new Date()) {
  type Slot = T['slots'][number];
  const { task_skill_category, slots, ...rest } = task;
  return {
    ...rest,
    skill_category: task_skill_category.map((c) => c.skill_CATEGORY_NAME),
    slots: (slots as Slot[]).map((slot) => {
      const { _count, ...data } = slot;
      return {
        ...data,
        assigned: _count.task_assign,
        remaining: Math.max(slot.capacity - _count.task_assign, 0),
        availability: slotAvailability(slot, _count.task_assign, now),
      };
    }),
  };
}
