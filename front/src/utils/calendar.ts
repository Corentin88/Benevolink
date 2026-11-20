// Calendrier « Mes engagements » : fonctions pures, jours calculés en Europe/Paris
// (testé par `npm run test:unit`, y compris le changement d'heure de fin octobre).
import type { CalendarItem, CalendarItemKind } from "../interfaces/Discovery.ts";

export const PARIS = "Europe/Paris";
export type CalendarView = "month" | "week" | "agenda";

/** Clé de jour « YYYY-MM-DD » (jour civil, sans fuseau). */
export type DayKey = string;

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: PARIS,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Jour civil parisien d'un instant ISO (ou Date). */
export function parisDayKey(value: string | Date): DayKey {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = dayFormatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function todayKey(now: Date = new Date()): DayKey {
  return parisDayKey(now);
}

const toUtc = (key: DayKey) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fromUtc = (date: Date): DayKey => date.toISOString().slice(0, 10);

export function addDays(key: DayKey, days: number): DayKey {
  const date = toUtc(key);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

/** Lundi = 0 … dimanche = 6. */
export function weekdayIndex(key: DayKey): number {
  return (toUtc(key).getUTCDay() + 6) % 7;
}

export function startOfWeek(key: DayKey): DayKey {
  return addDays(key, -weekdayIndex(key));
}

export function monthOf(key: DayKey): { year: number; month: number } {
  const [y, m] = key.split("-").map(Number);
  return { year: y, month: m };
}

const firstOfMonth = (year: number, month: number) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
const lastOfMonth = (year: number, month: number) => fromUtc(new Date(Date.UTC(year, month, 0)));

export interface GridDay {
  key: DayKey;
  inMonth: boolean;
}

/** Grille du mois (semaines commençant le lundi), 4 à 6 lignes de 7 jours. */
export function monthGrid(year: number, month: number): GridDay[][] {
  const first = firstOfMonth(year, month);
  const last = lastOfMonth(year, month);
  const weeks: GridDay[][] = [];
  for (let cursor = startOfWeek(first); cursor <= last; cursor = addDays(cursor, 7)) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const key = addDays(cursor, i);
        return { key, inMonth: key.slice(0, 7) === first.slice(0, 7) };
      }),
    );
  }
  return weeks;
}

export function weekDays(key: DayKey): DayKey[] {
  const start = startOfWeek(key);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Période affichée (bornes incluses) : mois = grille du mois, agenda = mois, semaine = lundi-dimanche. */
export function visibleRange(view: CalendarView, anchor: DayKey): { from: DayKey; to: DayKey } {
  if (view === "week") {
    const days = weekDays(anchor);
    return { from: days[0], to: days[6] };
  }
  const { year, month } = monthOf(anchor);
  if (view === "agenda") return { from: firstOfMonth(year, month), to: lastOfMonth(year, month) };
  const grid = monthGrid(year, month);
  return { from: grid[0][0].key, to: grid[grid.length - 1][6].key };
}

/** Précédent / suivant : ±1 semaine en vue semaine, ±1 mois sinon (jour ramené à la fin du mois si besoin). */
export function shiftAnchor(view: CalendarView, anchor: DayKey, direction: -1 | 1): DayKey {
  if (view === "week") return addDays(anchor, 7 * direction);
  const { year, month } = monthOf(anchor);
  const day = Number(anchor.slice(8, 10));
  const target = new Date(Date.UTC(year, month - 1 + direction, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return fromUtc(target);
}

export interface DayEntry {
  /** Clé stable : élément + jour (une entrée par élément et par jour) */
  id: string;
  dayKey: DayKey;
  item: CalendarItem;
  /** Élément multi-jours : suite du jour précédent / continue le lendemain */
  fromPrevious: boolean;
  toNext: boolean;
}

/** Jours couverts par un élément ; une fin exactement à minuit n'ouvre pas un jour de plus. */
export function itemDays(item: CalendarItem): DayKey[] {
  const start = new Date(item.start);
  const end = new Date(item.end);
  if (Number.isNaN(start.getTime())) return [];
  const last = Number.isNaN(end.getTime()) || end <= start ? start : new Date(end.getTime() - 1);
  const firstKey = parisDayKey(start);
  const lastKey = parisDayKey(last);
  const days: DayKey[] = [];
  for (let key = firstKey; key <= lastKey && days.length < 60; key = addDays(key, 1)) days.push(key);
  return days;
}

/**
 * Regroupe les éléments par jour dans [from, to]. Un même élément (clé) n'apparaît qu'une fois
 * par jour, même s'il est fourni plusieurs fois ; un élément multi-jours apparaît chaque jour.
 */
export function groupByDay(items: CalendarItem[], from: DayKey, to: DayKey): Map<DayKey, DayEntry[]> {
  const groups = new Map<DayKey, DayEntry[]>();
  const seen = new Set<string>();
  for (const item of items) {
    const days = itemDays(item);
    days.forEach((dayKey, index) => {
      if (dayKey < from || dayKey > to) return;
      const id = `${item.key}@${dayKey}`;
      if (seen.has(id)) return;
      seen.add(id);
      const entry: DayEntry = { id, dayKey, item, fromPrevious: index > 0, toNext: index < days.length - 1 };
      groups.set(dayKey, [...(groups.get(dayKey) ?? []), entry]);
    });
  }
  for (const entries of groups.values()) {
    entries.sort((a, b) => a.item.start.localeCompare(b.item.start) || a.item.key.localeCompare(b.item.key));
  }
  return groups;
}

const timeFormatter = new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, hour: "2-digit", minute: "2-digit" });
/** Heure parisienne « 14:30 ». */
export const formatTime = (iso: string) => timeFormatter.format(new Date(iso));

export function formatDay(
  key: DayKey,
  options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" },
): string {
  // Midi UTC : jamais de décalage de jour quel que soit le fuseau d'affichage
  return new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(new Date(`${key}T12:00:00Z`));
}

/** Plage horaire d'un élément pour le jour affiché. */
export function timeLabel(entry: DayEntry): string {
  const { item, fromPrevious, toNext } = entry;
  if (fromPrevious && toNext) return "Toute la journée";
  if (fromPrevious) return `Jusqu'à ${formatTime(item.end)}`;
  if (toNext) return `Dès ${formatTime(item.start)}`;
  return `${formatTime(item.start)} – ${formatTime(item.end)}`;
}

export const KIND_ORDER: CalendarItemKind[] = [
  "assignment",
  "application",
  "waitlist",
  "offer",
  "reconfirmation",
  "completed",
  "cancelled",
  "favorite",
];
