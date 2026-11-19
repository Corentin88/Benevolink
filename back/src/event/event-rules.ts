import {
  event_status,
  task_slot_status,
  task_type,
} from 'prisma/generated/prisma/enums';

/**
 * Règles métier du cycle de vie d'un événement (BL-EVT-02, 04, 05, 06, 07).
 * Fonctions pures : aucune dépendance Prisma, testables unitairement.
 */

/** Statuts listés publiquement (accueil, recherche, carte) : candidatures possibles. */
export const LISTED_EVENT_STATUSES: event_status[] = [
  event_status.published,
  event_status.in_progress,
];

/** Statuts dans lesquels l'événement peut encore être modifié. */
export const EDITABLE_EVENT_STATUSES: event_status[] = [
  event_status.draft,
  event_status.published,
  event_status.in_progress,
];

/** Statuts depuis lesquels une annulation ou une clôture est possible. */
export const ACTIVE_PUBLISHED_STATUSES: event_status[] = [
  event_status.published,
  event_status.in_progress,
];

/** Durée maximale d'un créneau [PROPOSÉ V1] : au-delà, découper en plusieurs créneaux. */
export const MAX_SLOT_DURATION_HOURS = 24;

export interface SlotTimingInfo {
  start: Date;
  end: Date;
  capacity: number;
  status: task_slot_status;
}

export interface TaskTimingInfo {
  name: string;
  type: task_type;
  slots: SlotTimingInfo[];
  /** Catégories de mission (6b), vérifiées à la publication */
  _count?: Record<string, number>;
}

export interface PublishableEventInfo {
  name: string | null;
  description: string | null;
  start: Date | null;
  end: Date | null;
  address: {
    city: string | null;
    postal_code: string | null;
    country: string | null;
    street: string | null;
  } | null;
  task: TaskTimingInfo[];
}

/** Créneaux qui comptent pour la publication et les besoins (un créneau annulé n'existe plus). */
export function liveSlots<T extends { status: task_slot_status }>(slots: T[]) {
  return slots.filter((slot) => slot.status !== task_slot_status.cancelled);
}

/**
 * Cohérence horaire d'un créneau (BL-TASK-01, BL-EVT-07) [PROPOSÉ V1] :
 *  - fin postérieure au début, durée ≤ 24 h (un créneau peut traverser minuit) ;
 *  - phase `during` : entièrement compris dans la période de l'événement ;
 *  - phase `before` : commence au plus tard au début de l'événement, finit au plus tard à sa fin ;
 *  - phase `after`  : commence au plus tôt au début de l'événement, finit au plus tôt à sa fin.
 * Un créneau n'occupe jamais obligatoirement toute la durée de l'événement.
 * Sans dates d'événement (brouillon), seules les deux premières règles s'appliquent.
 */
export function slotTimingIssue(
  type: task_type,
  slot: { start: Date; end: Date },
  eventStart: Date | null,
  eventEnd: Date | null,
  label = 'Créneau',
): string | null {
  const duration = slot.end.getTime() - slot.start.getTime();
  if (duration <= 0) return `${label} : la fin doit être postérieure au début.`;
  if (duration > MAX_SLOT_DURATION_HOURS * 3_600_000)
    return `${label} : un créneau ne peut pas dépasser ${MAX_SLOT_DURATION_HOURS} h, découpez-le en plusieurs créneaux.`;
  if (!eventStart || !eventEnd) return null;
  if (type === task_type.during) {
    if (slot.start < eventStart || slot.end > eventEnd)
      return `${label} : un créneau « pendant » doit se dérouler pendant l'événement.`;
  } else if (type === task_type.before) {
    if (slot.start > eventStart || slot.end > eventEnd)
      return `${label} : un créneau « avant » doit commencer avant le début de l'événement.`;
  } else if (type === task_type.after) {
    if (slot.start < eventStart || slot.end < eventEnd)
      return `${label} : un créneau « après » doit se terminer après la fin de l'événement.`;
  }
  return null;
}

/**
 * Liste des manques empêchant la publication (BL-EVT-02, BL-EVT-07). Vide : publiable.
 * `requireFuture` : à la publication, l'événement et ses créneaux ouverts doivent être à venir.
 */
export function collectPublishIssues(
  event: PublishableEventInfo,
  now: Date,
  {
    requireFuture = true,
    requireCategory = false,
  }: { requireFuture?: boolean; requireCategory?: boolean } = {},
): string[] {
  const issues: string[] = [];
  if (!event.name?.trim()) issues.push('Le titre est obligatoire.');
  if (!event.description?.trim())
    issues.push('La description est obligatoire.');
  const address = event.address;
  if (
    !address?.street?.trim() ||
    !address.city?.trim() ||
    !address.postal_code?.trim() ||
    !address.country?.trim()
  )
    issues.push('Le lieu (rue, ville, code postal, pays) est obligatoire.');

  if (!event.start || !event.end) {
    issues.push('Les dates de début et de fin sont obligatoires.');
  } else {
    if (event.end.getTime() <= event.start.getTime())
      issues.push('La fin de l’événement doit être postérieure à son début.');
    if (requireFuture && event.start.getTime() <= now.getTime())
      issues.push('Le début de l’événement doit être dans le futur.');
  }

  if (event.task.length === 0) {
    issues.push('Ajoutez au moins une tâche avec ses créneaux.');
  }
  for (const task of event.task) {
    const slots = liveSlots(task.slots);
    if (slots.length === 0)
      issues.push(`Tâche « ${task.name} » : ajoutez au moins un créneau.`);
    // Lot 6b : catégorie de mission exigée à la publication (pas pour un événement déjà publié
    // avec d'anciennes tâches non classées : aucune catégorie attribuée arbitrairement)
    if (requireCategory && (task._count?.task_skill_category ?? 0) === 0)
      issues.push(
        `Tâche « ${task.name} » : choisissez sa catégorie de mission.`,
      );
    slots.forEach((slot, index) => {
      const label = `Tâche « ${task.name} », créneau ${index + 1}`;
      if (!Number.isInteger(slot.capacity) || slot.capacity < 1)
        issues.push(`${label} : la capacité doit être d'au moins un bénévole.`);
      const timing = slotTimingIssue(
        task.type,
        slot,
        event.start,
        event.end,
        label,
      );
      if (timing) issues.push(timing);
      if (
        requireFuture &&
        slot.status === task_slot_status.open &&
        slot.start.getTime() <= now.getTime()
      )
        issues.push(`${label} : il doit commencer dans le futur.`);
    });
  }
  return issues;
}

/**
 * Clôture manuelle (BL-EVT-05) : uniquement après la fin effective (lot 7a : fin prévue et
 * dernière mission non annulée), jamais deux fois. `end` = fin effective.
 */
export function closeIssue(
  status: event_status,
  end: Date | null,
  now: Date,
): string | null {
  if (status === event_status.end) return 'Cet événement est déjà clôturé.';
  if (!ACTIVE_PUBLISHED_STATUSES.includes(status))
    return 'Seul un événement publié peut être clôturé.';
  if (!end || end.getTime() > now.getTime())
    return 'La clôture n’est possible qu’après la fin de l’événement et de sa dernière mission.';
  return null;
}

/** Statut horaire attendu d'un événement publié (début / fin atteints). */
export function timeBasedStatus(
  status: event_status,
  start: Date | null,
  end: Date | null,
  now: Date,
): event_status {
  if (!ACTIVE_PUBLISHED_STATUSES.includes(status) || !start || !end)
    return status;
  if (end.getTime() <= now.getTime()) return event_status.end;
  if (start.getTime() <= now.getTime()) return event_status.in_progress;
  return status;
}
