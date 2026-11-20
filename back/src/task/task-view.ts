import { readPractical } from 'src/discovery/practical-info';
import { presentCategories } from './task-category';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  task_slot_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';

/** Candidatures encore actives (ni refusées ni annulées). */
export const ACTIVE_APPLICATION_STATES: user_apply_task_state[] = [
  user_apply_task_state.accept,
  user_apply_task_state.in_progress,
  user_apply_task_state.waitlisted,
];

/**
 * Affectations qui occupent une place du créneau (capacité) : toutes sauf les annulées.
 * Une affectation `change_pending` garde sa place tant que le bénévole n'a pas répondu.
 */
export const SEAT_HOLDING_ASSIGNMENT_STATUSES: assignment_status[] = [
  assignment_status.active,
  assignment_status.change_pending,
  assignment_status.cancellation_requested,
  assignment_status.completed,
  assignment_status.no_show,
];

/** Engagements à venir encore modifiables : concernés par un changement d'horaire. */
export const ENGAGED_ASSIGNMENT_STATUSES: assignment_status[] = [
  assignment_status.active,
  assignment_status.change_pending,
  assignment_status.cancellation_requested,
];

/**
 * Affectations confirmées pour le contrôle des chevauchements (BL-TASK-02) : une affectation
 * `change_pending` n'est pas encore un accord sur le nouvel horaire.
 */
export const CONFIRMED_ASSIGNMENT_STATUSES: assignment_status[] = [
  assignment_status.active,
  assignment_status.cancellation_requested,
];

export const SEAT_HOLDING = {
  status: { in: SEAT_HOLDING_ASSIGNMENT_STATUSES },
} satisfies Prisma.task_assignWhereInput;

/** Créneau tel que lu pour l'affichage : affectations comptées, jamais listées. */
export const SLOT_SELECT = {
  id: true,
  start: true,
  end: true,
  capacity: true,
  status: true,
  version: true,
  _count: {
    select: {
      task_assign: { where: SEAT_HOLDING },
      // Places proposées à la liste d'attente : réservées tant que la proposition est ouverte
      waitlist_offers: { where: { status: 'pending' } },
      user_apply_task: { where: { state: user_apply_task_state.waitlisted } },
    },
  },
} satisfies Prisma.task_slotSelect;

/**
 * Tâche telle que renvoyée par l'API (fiche événement, listes, gestion) : créneaux triés,
 * compétences recherchées (catalogue), nombre d'inscrits. L'ancien JSON `slot_task` n'est plus
 * exposé ; les anciennes catégories sont renvoyées à part, en lecture seule.
 */
export const TASK_INCLUDE = {
  include: {
    _count: { select: { task_assign: { where: SEAT_HOLDING } } },
    slots: {
      select: SLOT_SELECT,
      orderBy: [{ start: 'asc' }, { id: 'asc' }],
    },
    task_skill: {
      select: { skill_name: true },
      orderBy: { skill_name: 'asc' },
    },
    task_skill_category: { select: { skill_CATEGORY_NAME: true } },
    /** Lot 8 : adresse spécifique facultative de la mission */
    address: {
      select: {
        id: true,
        num: true,
        street: true,
        city: true,
        postal_code: true,
        country: true,
        latitude: true,
        longitude: true,
      },
    },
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
  _count: {
    task_assign: number;
    waitlist_offers: number;
    user_apply_task: number;
  };
};
type RawTask = {
  slots: RawSlot[];
  task_skill: { skill_name: string }[];
  task_skill_category: { skill_CATEGORY_NAME: string }[];
};

/**
 * Ajoute places restantes et disponibilité à chaque créneau, aplatit les compétences.
 * `category` : catégorie de mission principale (6b) ; `categories` : toutes, pour une ancienne
 * tâche classée dans plusieurs catégories (historique conservé, `category` nul).
 */
export function presentTask<T extends RawTask>(task: T, now = new Date()) {
  type Slot = T['slots'][number];
  const { task_skill, task_skill_category, slots, ...withRaw } = task;
  // Lot 8 : informations pratiques exposées sous forme validée
  const { practical_info, ...rest } = withRaw as typeof withRaw & {
    practical_info?: unknown;
  };
  return {
    ...rest,
    practicalInfo: readPractical(practical_info),
    skills: task_skill.map((s) => s.skill_name),
    ...presentCategories(
      task_skill_category.map((c) => ({ name: c.skill_CATEGORY_NAME })),
    ),
    slots: (slots as Slot[]).map((slot) => {
      const { _count, ...data } = slot;
      const taken = _count.task_assign + _count.waitlist_offers;
      return {
        ...data,
        assigned: _count.task_assign,
        /** Places réservées par une proposition à la liste d'attente */
        offered: _count.waitlist_offers,
        waitlist: _count.user_apply_task,
        remaining: Math.max(slot.capacity - taken, 0),
        availability: slotAvailability(slot, taken, now),
      };
    }),
  };
}
