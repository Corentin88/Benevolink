/** Formatage des cartes de découverte (dates, distance, urgence, places). Fonctions pures. */
import type { EventCardData, Urgency } from "../interfaces/Discovery.ts";

const DEFAULT_TZ = "Europe/Paris";

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone }).format(date);
}

/** « 850 m », « 3,4 km », « 27 km » ; null si inconnue. */
export function formatDistance(km: number | null | undefined): string | null {
  if (km === null || km === undefined || !Number.isFinite(km) || km < 0) return null;
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  if (km < 10) return `${(Math.round(km * 10) / 10).toString().replace(".", ",")} km`;
  return `${Math.round(km)} km`;
}

/** « 45 min », « 2 h », « 2 h 30 ». */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${String(rest).padStart(2, "0")}` : `${h} h`;
}

/** Dates d'une carte événement : « sam. 6 juin » ou « 6 – 8 juin » ; « Dates à venir » si absentes. */
export function formatCardDates(start: string | null, end: string | null, timeZone = DEFAULT_TZ): string {
  if (!start) return "Dates à venir";
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  const one = new Intl.DateTimeFormat("fr-FR", { timeZone, weekday: "short", day: "numeric", month: "short" });
  if (!e || dayKey(s, timeZone) === dayKey(e, timeZone)) return one.format(s);
  const dayOnly = new Intl.DateTimeFormat("fr-FR", { timeZone, day: "numeric" });
  const sameMonth = new Intl.DateTimeFormat("fr-FR", { timeZone, month: "numeric", year: "numeric" });
  if (sameMonth.format(s) === sameMonth.format(e)) {
    const month = new Intl.DateTimeFormat("fr-FR", { timeZone, month: "short" }).format(e);
    return `${dayOnly.format(s)} – ${dayOnly.format(e)} ${month}`;
  }
  const short = new Intl.DateTimeFormat("fr-FR", { timeZone, day: "numeric", month: "short" });
  return `${short.format(s)} – ${short.format(e)}`;
}

/** Horaires d'une mission : « sam. 6 juin · 09:00 – 12:00 » (fin sur un autre jour : jour ajouté). */
export function formatMissionWhen(start: string, end: string, timeZone = DEFAULT_TZ): string {
  const s = new Date(start);
  const e = new Date(end);
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone, weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit" });
  const tail = dayKey(s, timeZone) === dayKey(e, timeZone) ? time.format(e) : `${day.format(e)} ${time.format(e)}`;
  return `${day.format(s)} · ${time.format(s)} – ${tail}`;
}

export interface UrgencyMeta {
  label: string;
  tone: "danger" | "warning" | "neutral";
}

/** Badge d'urgence ; « en recrutement » n'est pas une urgence : aucun badge sur les cartes. */
export function urgencyBadge(urgency: Urgency | undefined): UrgencyMeta | null {
  if (urgency === "urgent") return { label: "Urgent", tone: "danger" };
  if (urgency === "needed") return { label: "Besoin proche", tone: "warning" };
  return null;
}

export interface SeatsMeta {
  label: string;
  tone: "brand" | "warning" | "neutral";
}

/** Disponibilité d'une carte événement ; null si l'événement n'a pas de mission. */
export function seatsMeta(card: Pick<EventCardData, "hasMissions" | "full" | "freeSeats" | "waitlist">): SeatsMeta | null {
  if (!card.hasMissions) return null;
  if (card.freeSeats > 0) return { label: `${card.freeSeats} place${card.freeSeats > 1 ? "s" : ""} libre${card.freeSeats > 1 ? "s" : ""}`, tone: "brand" };
  if (card.waitlist) return { label: "Complet · liste d'attente", tone: "warning" };
  if (card.full) return { label: "Complet", tone: "neutral" };
  return null;
}

/** Disponibilité d'une mission (créneau). */
export function missionSeatsMeta(
  availability: "open" | "full" | "closed" | "cancelled" | "past",
  freeSeats: number,
): SeatsMeta {
  if (availability === "open") return { label: `${freeSeats} place${freeSeats > 1 ? "s" : ""} libre${freeSeats > 1 ? "s" : ""}`, tone: "brand" };
  if (availability === "full") return { label: "Complet · liste d'attente", tone: "warning" };
  if (availability === "closed") return { label: "Inscriptions fermées", tone: "neutral" };
  if (availability === "cancelled") return { label: "Annulée", tone: "neutral" };
  return { label: "Terminée", tone: "neutral" };
}

export const PHASE_NAMES = { before: "Avant", during: "Pendant", after: "Après" } as const;
