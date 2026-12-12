import type { MyApplication, MyAssignment } from "../interfaces/Application";

/**
 * Classement de « Mes candidatures » (lot 4e), sur les dates réelles des créneaux et les statuts
 * de l'API (jamais sur le seul statut de l'affectation) :
 *  - en cours : propositions de place à traiter (échéance la plus proche d'abord), candidatures
 *    ouvertes puis missions à venir ou en cours (début le plus proche d'abord) ;
 *  - historique : tout créneau terminé ou annulé, toute démarche close (le plus récent d'abord).
 */
const ENGAGED = ["active", "change_pending", "cancellation_requested"];
const OPEN_APPLICATIONS = ["in_progress", "waitlisted"];

const time = (iso: string) => new Date(iso).getTime();
const byStartAsc = (a: { slot: { start: string } }, b: { slot: { start: string } }) =>
  time(a.slot.start) - time(b.slot.start);

/** Créneau terminé ou annulé (ou événement annulé) : plus rien à faire « en cours » */
export const slotIsOver = (slot: MyAssignment["slot"], now: number) =>
  slot.status === "cancelled" || slot.event.status === "cancelled" || time(slot.end) <= now;

/** Désistement proposé seulement avant le début d'une mission engagée (l'API tranche) */
export const canWithdraw = (m: MyAssignment, now: number) =>
  ENGAGED.includes(m.status) && !slotIsOver(m.slot, now) && time(m.slot.start) > now;

/**
 * Mission terminée jamais pointée par l'équipe (créneau achevé avant une éventuelle annulation de
 * l'événement compris : il reste pointable). Jamais « effectuée » par défaut.
 */
export const awaitsAttendance = (m: MyAssignment, now: number, recorded: boolean) =>
  !recorded && m.status !== "cancelled" && m.slot.status !== "cancelled" && time(m.slot.end) <= now;

export const isOpenApplication = (a: MyApplication) => OPEN_APPLICATIONS.includes(a.state);

export type HistoryItem =
  | { kind: "mission"; item: MyAssignment }
  | { kind: "application"; item: MyApplication };

export function classifyMyApplications(applications: MyApplication[], assignments: MyAssignment[], now: number) {
  const live = (a: MyApplication) => isOpenApplication(a) && !slotIsOver(a.slot, now);
  const offers = applications
    .filter((a) => live(a) && a.state === "waitlisted" && a.offer?.status === "pending")
    .sort((a, b) => time(a.offer!.expires_at) - time(b.offer!.expires_at) || byStartAsc(a, b));
  const openApps = applications
    .filter((a) => live(a) && !offers.includes(a))
    // En attente de décision avant la liste d'attente, puis par date de début
    .sort((a, b) => Number(a.state === "waitlisted") - Number(b.state === "waitlisted") || byStartAsc(a, b));
  const missions = assignments
    .filter((m) => ENGAGED.includes(m.status) && !slotIsOver(m.slot, now))
    .sort(byStartAsc);
  const history: HistoryItem[] = [
    ...assignments.filter((m) => !missions.includes(m)).map((item) => ({ kind: "mission" as const, item })),
    ...applications
      .filter((a) => !offers.includes(a) && !openApps.includes(a))
      .map((item) => ({ kind: "application" as const, item })),
  ].sort((a, b) => time(b.item.slot.start) - time(a.item.slot.start) || b.item.id - a.item.id);
  return { offers, openApps, missions, history };
}

/**
 * Message d'une action sur une proposition de place (`o<id>`), une candidature (`a<id>`) ou une
 * mission (`m<id>`) dont la carte a quitté la liste « en cours » (place acceptée ou refusée,
 * candidature retirée, désistement) ou changement d'horaire (`r<id>`) accepté ou refusé, dont la
 * carte a quitté « À traiter » : à afficher en tête de page, sinon il disparaîtrait avec la carte.
 */
export function isDetachedFeedback(key: string, visibleKeys: readonly string[]) {
  return /^[oamr]\d+$/.test(key) && !visibleKeys.includes(key);
}
