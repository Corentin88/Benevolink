import { event_status, task_type } from 'prisma/generated/prisma/enums';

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

export interface TaskTimingInfo {
  name: string;
  type: task_type;
  start: Date;
  end: Date;
  number_of_volunteer: number;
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

/**
 * Cohérence horaire d'une tâche par rapport à l'événement [PROPOSÉ V1] :
 *  - `during` : entièrement comprise dans la période de l'événement ;
 *  - `before` : commence au plus tard au début de l'événement, finit au plus tard à sa fin ;
 *  - `after`  : commence au plus tôt au début de l'événement, finit au plus tôt à sa fin.
 * Une tâche n'occupe jamais obligatoirement toute la durée de l'événement.
 */
export function taskTimingIssue(
  task: TaskTimingInfo,
  eventStart: Date,
  eventEnd: Date,
): string | null {
  const label = `Tâche « ${task.name} »`;
  if (task.end.getTime() <= task.start.getTime())
    return `${label} : la fin doit être postérieure au début.`;
  if (task.type === task_type.during) {
    if (task.start < eventStart || task.end > eventEnd)
      return `${label} : une tâche « pendant » doit se dérouler pendant l'événement.`;
  } else if (task.type === task_type.before) {
    if (task.start > eventStart || task.end > eventEnd)
      return `${label} : une tâche « avant » doit commencer avant le début de l'événement.`;
  } else if (task.type === task_type.after) {
    if (task.start < eventStart || task.end < eventEnd)
      return `${label} : une tâche « après » doit se terminer après la fin de l'événement.`;
  }
  return null;
}

/**
 * Liste des manques empêchant la publication (BL-EVT-02, BL-EVT-07). Vide : publiable.
 * `requireFuture` : à la publication, l'événement et ses tâches doivent être à venir.
 */
export function collectPublishIssues(
  event: PublishableEventInfo,
  now: Date,
  { requireFuture = true }: { requireFuture?: boolean } = {},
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
    issues.push('Ajoutez au moins une tâche avec ses besoins en bénévoles.');
  }
  for (const task of event.task) {
    if (
      !Number.isInteger(task.number_of_volunteer) ||
      task.number_of_volunteer < 1
    )
      issues.push(
        `Tâche « ${task.name} » : la capacité doit être d'au moins un bénévole.`,
      );
    if (event.start && event.end) {
      const timing = taskTimingIssue(task, event.start, event.end);
      if (timing) issues.push(timing);
    }
    if (requireFuture && task.start.getTime() <= now.getTime())
      issues.push(
        `Tâche « ${task.name} » : elle doit commencer dans le futur.`,
      );
  }
  return issues;
}

/** Clôture manuelle (BL-EVT-05) : uniquement après l'heure de fin prévue, jamais deux fois. */
export function closeIssue(
  status: event_status,
  end: Date | null,
  now: Date,
): string | null {
  if (status === event_status.end) return 'Cet événement est déjà clôturé.';
  if (!ACTIVE_PUBLISHED_STATUSES.includes(status))
    return 'Seul un événement publié peut être clôturé.';
  if (!end || end.getTime() > now.getTime())
    return 'La clôture n’est possible qu’après l’heure de fin prévue.';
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
