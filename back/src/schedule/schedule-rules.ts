import { task_type } from 'prisma/generated/prisma/enums';

/**
 * Règles pures des reports et reconfirmations (BL-EVT-03, BL-TASK-02, REC-08).
 * Aucune dépendance Prisma : testables unitairement.
 */

export interface Period {
  start: Date;
  end: Date;
}

/** Deux périodes se chevauchent (bornes exclusives : 10h-12h et 12h-14h sont compatibles). */
export function overlaps(a: Period, b: Period): boolean {
  return (
    a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime()
  );
}

export function samePeriod(a: Period, b: Period): boolean {
  return (
    a.start.getTime() === b.start.getTime() &&
    a.end.getTime() === b.end.getTime()
  );
}

/**
 * Nouveaux horaires d'un créneau lors du report d'un événement [PROPOSÉ V1] : les créneaux
 * « avant » et « pendant » suivent le début de l'événement, les créneaux « après » suivent sa fin.
 * La durée du créneau est conservée.
 */
export function shiftSlotForReschedule(
  type: task_type,
  slot: Period,
  oldEvent: Period,
  newEvent: Period,
): Period {
  const delta =
    type === task_type.after
      ? newEvent.end.getTime() - oldEvent.end.getTime()
      : newEvent.start.getTime() - oldEvent.start.getTime();
  return {
    start: new Date(slot.start.getTime() + delta),
    end: new Date(slot.end.getTime() + delta),
  };
}

/**
 * Classification d'une modification d'horaires :
 *  - `minor` : aucun engagement (affectation ou candidature en attente) concerné ;
 *  - `important` : au moins un engagement concerné → reconfirmation individuelle.
 * Les modifications interdites sont refusées avant classification (statut, créneau commencé).
 */
export type ChangeClassification = 'minor' | 'important';

export function classifyChange(engaged: number): ChangeClassification {
  return engaged > 0 ? 'important' : 'minor';
}
