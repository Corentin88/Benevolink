/**
 * Règles pures du suivi des participations (lot 4c). Aucune dépendance Prisma.
 */

export type Outcome = 'present' | 'partial' | 'absent';
export type AbsenceStatus = 'pending' | 'justified' | 'unjustified';
export type KarmaStatus = 'pending' | 'confirmed' | 'dismissed';
export type SlotPhase = 'upcoming' | 'in_progress' | 'finished';

export function slotPhase(
  slot: { start: Date; end: Date },
  now: Date,
): SlotPhase {
  if (now < slot.start) return 'upcoming';
  if (now < slot.end) return 'in_progress';
  return 'finished';
}

export function slotMinutes(slot: { start: Date; end: Date }): number {
  return Math.round((slot.end.getTime() - slot.start.getTime()) / 60_000);
}

/**
 * Pointage possible ? Présence : après la fin du créneau. Absence : après son début.
 * Départ anticipé : après le début, durée effectuée strictement inférieure au créneau et
 * déjà écoulée. Renvoie un code d'erreur métier, ou null si le pointage est permis.
 */
export function attendanceTimingError(
  outcome: Outcome,
  slot: { start: Date; end: Date },
  now: Date,
  minutesWorked?: number | null,
): { code: string; message: string } | null {
  const phase = slotPhase(slot, now);
  if (outcome === 'present' && phase !== 'finished')
    return {
      code: 'MISSION_NOT_FINISHED',
      message: 'La participation se confirme après la fin du créneau.',
    };
  if (phase === 'upcoming')
    return {
      code: 'MISSION_NOT_STARTED',
      message: 'Le créneau n’a pas encore commencé.',
    };
  if (outcome === 'partial') {
    const total = slotMinutes(slot);
    const elapsed = Math.floor((now.getTime() - slot.start.getTime()) / 60_000);
    if (
      !Number.isInteger(minutesWorked) ||
      minutesWorked! < 1 ||
      minutesWorked! >= total
    )
      return {
        code: 'INVALID_DURATION',
        message: `La durée effectuée doit être comprise entre 1 et ${total - 1} minutes.`,
      };
    if (minutesWorked! > elapsed)
      return {
        code: 'INVALID_DURATION',
        message:
          'La durée effectuée dépasse le temps écoulé depuis le début du créneau.',
      };
  }
  return null;
}

/**
 * Événements de karma attendus pour un pointage (au plus un par nature et par affectation) :
 *  - participation : présence ou départ anticipé confirmés ;
 *  - no_show : absence (à examiner → en attente, injustifiée → retenue, justifiée → écartée) ;
 *  - late_replacement : participation complète → retenu ; départ anticipé → décision explicite
 *    de l'équipe (`bonus` : true retenu, false écarté ; un départ non justifié n'y ouvre pas
 *    droit) ; absence → écarté.
 * null : aucun événement à créer (un événement existant est alors écarté).
 */
export function karmaPlan(
  outcome: Outcome,
  absence: AbsenceStatus | null,
  bonus: boolean | null = null,
): {
  participation: KarmaStatus | null;
  no_show: KarmaStatus | null;
  late_replacement: KarmaStatus;
} {
  const attended = outcome !== 'absent';
  return {
    participation: attended ? 'confirmed' : null,
    no_show: attended
      ? null
      : absence === 'unjustified'
        ? 'confirmed'
        : absence === 'justified'
          ? 'dismissed'
          : 'pending',
    late_replacement:
      outcome === 'present' || (outcome === 'partial' && bonus === true)
        ? 'confirmed'
        : 'dismissed',
  };
}
