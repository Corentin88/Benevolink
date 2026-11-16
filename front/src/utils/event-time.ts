/**
 * Horaires d'événement (BL-EVT-07) : instants stockés en UTC, saisis et affichés dans le
 * fuseau IANA de l'événement (Europe/Paris par défaut), indépendamment du fuseau du navigateur.
 */

export const DEFAULT_EVENT_TIMEZONE = "Europe/Paris";

/** Décalage (ms) du fuseau `timeZone` par rapport à UTC à l'instant `date`. */
function timeZoneOffset(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/** Valeur d'un champ datetime-local (« 2026-06-01T14:30 ») saisie dans `timeZone` → ISO UTC. */
export function zonedInputToIso(value: string, timeZone = DEFAULT_EVENT_TIMEZONE): string {
  const [datePart, timePart = "00:00"] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [h, min] = timePart.split(":").map(Number);
  const naiveUtc = Date.UTC(y, m - 1, d, h, min);
  // Deux passes : le décalage peut changer autour d'un changement d'heure
  let instant = naiveUtc - timeZoneOffset(new Date(naiveUtc), timeZone);
  instant = naiveUtc - timeZoneOffset(new Date(instant), timeZone);
  return new Date(instant).toISOString();
}

/** Instant → valeur de champ datetime-local dans `timeZone`. */
export function isoToZonedInput(date: Date | string, timeZone = DEFAULT_EVENT_TIMEZONE): string {
  const instant = new Date(date);
  const local = new Date(instant.getTime() + timeZoneOffset(instant, timeZone));
  return local.toISOString().slice(0, 16);
}

/** « samedi 6 juin 2026 » */
export function formatEventDate(date: Date | string, timeZone = DEFAULT_EVENT_TIMEZONE): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone, dateStyle: "full" }).format(new Date(date));
}

/** « 14:30 » */
export function formatEventTime(date: Date | string, timeZone = DEFAULT_EVENT_TIMEZONE): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone, timeStyle: "short" }).format(new Date(date));
}

/** Plage lisible : « samedi 6 juin 2026, 09:00 – 18:00 » ou sur plusieurs jours. */
export function formatEventRange(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
  timeZone = DEFAULT_EVENT_TIMEZONE,
): string {
  if (!start || !end) return "Dates à définir";
  const sameDay =
    new Intl.DateTimeFormat("fr-CA", { timeZone }).format(new Date(start)) ===
    new Intl.DateTimeFormat("fr-CA", { timeZone }).format(new Date(end));
  if (sameDay) return `${formatEventDate(start, timeZone)}, ${formatEventTime(start, timeZone)} – ${formatEventTime(end, timeZone)}`;
  const short = new Intl.DateTimeFormat("fr-FR", { timeZone, dateStyle: "medium", timeStyle: "short" });
  return `Du ${short.format(new Date(start))} au ${short.format(new Date(end))}`;
}
