/**
 * Règles pures de la découverte (lot 8, CDC 6.3, 6.4) : périodes Europe/Paris, urgence, durée,
 * horaires, normalisation du texte, tolérance aux fautes. Aucune dépendance Prisma.
 */

export const PARIS = 'Europe/Paris';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ── Fuseau ──────────────────────────────────────────────────────────────────────────────────────

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = dimanche
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    });
    formatters.set(tz, f);
  }
  return f;
}
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function localParts(instant: Date, tz = PARIS): LocalParts {
  const parts = Object.fromEntries(
    formatter(tz)
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday),
  };
}

/** Instant UTC du minuit local (Y-M-D) dans le fuseau, changements d'heure compris. */
export function zonedMidnight(
  year: number,
  month: number,
  day: number,
  tz = PARIS,
): Date {
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = asUtc - target;
    if (diff === 0) break;
    guess -= diff;
  }
  return new Date(guess);
}

/** Minuit local du jour de `instant` décalé de `offsetDays` jours calendaires. */
export function localDayStart(instant: Date, offsetDays = 0, tz = PARIS) {
  const p = localParts(instant, tz);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + offsetDays));
  return zonedMidnight(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    tz,
  );
}

// ── Périodes (6.4) ──────────────────────────────────────────────────────────────────────────────

export const PERIODS = [
  'today',
  'tomorrow',
  'weekend',
  'week',
  'month',
  'custom',
] as const;
export type PeriodKey = (typeof PERIODS)[number];

export interface Range {
  from: Date;
  to: Date;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDay(raw: string): [number, number, number] | null {
  const m = ISO_DAY.exec(raw);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return [y, mo, d];
}

/**
 * Période relative réévaluée à chaque exécution (recherches enregistrées dynamiques).
 * Bornes semi-ouvertes [from, to[ en Europe/Paris. Week-end = samedi 00:00 → lundi 00:00
 * (le week-end en cours si l'on est samedi ou dimanche). Semaine / mois = 7 / 30 jours
 * glissants à partir d'aujourd'hui.
 */
export function periodRange(
  period: PeriodKey,
  now: Date,
  custom?: { from?: string; to?: string },
): Range | null {
  switch (period) {
    case 'today':
      return { from: localDayStart(now), to: localDayStart(now, 1) };
    case 'tomorrow':
      return { from: localDayStart(now, 1), to: localDayStart(now, 2) };
    case 'weekend': {
      const wd = localParts(now).weekday;
      const toSat = wd === 6 ? 0 : wd === 0 ? -1 : 6 - wd;
      return {
        from: localDayStart(now, toSat),
        to: localDayStart(now, toSat + 2),
      };
    }
    case 'week':
      return { from: localDayStart(now), to: localDayStart(now, 7) };
    case 'month':
      return { from: localDayStart(now), to: localDayStart(now, 30) };
    case 'custom': {
      const f = custom?.from ? parseIsoDay(custom.from) : null;
      const t = custom?.to ? parseIsoDay(custom.to) : null;
      if (!f && !t) return null;
      const from = f ? zonedMidnight(...f) : localDayStart(now);
      let end: Date;
      if (t) {
        // minuit local du lendemain du dernier jour (changement d'heure compris)
        const next = new Date(Date.UTC(t[0], t[1] - 1, t[2] + 1));
        end = zonedMidnight(
          next.getUTCFullYear(),
          next.getUTCMonth() + 1,
          next.getUTCDate(),
        );
      } else end = new Date(from.getTime() + 366 * DAY);
      return end > from ? { from, to: end } : null;
    }
  }
}

export function overlaps(
  start: Date | null,
  end: Date | null,
  range: Range,
): boolean {
  if (!start) return false;
  const e = end ?? start;
  return start < range.to && e > range.from;
}

// ── Créneaux : durée, horaires, urgence (6.4) ──────────────────────────────────────────────────

export const DURATIONS = ['lt2', '2to4', '4to8', 'gt8'] as const;
export type DurationKey = (typeof DURATIONS)[number];

export function durationBucket(start: Date, end: Date): DurationKey {
  const minutes = (end.getTime() - start.getTime()) / MINUTE;
  if (minutes < 120) return 'lt2';
  if (minutes < 240) return '2to4';
  if (minutes < 480) return '4to8';
  return 'gt8';
}

export const TIMES_OF_DAY = [
  'morning',
  'afternoon',
  'evening',
  'night',
] as const;
export type TimeOfDayKey = (typeof TIMES_OF_DAY)[number];

/** Tranche horaire de l'heure de DÉBUT du créneau (heure locale de l'événement). */
export function timeOfDay(start: Date, tz = PARIS): TimeOfDayKey {
  const h = localParts(start, tz).hour;
  if (h >= 6 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'afternoon';
  if (h >= 18 && h < 22) return 'evening';
  return 'night';
}

export const URGENCIES = ['recruiting', 'needed', 'urgent'] as const;
export type UrgencyKey = (typeof URGENCIES)[number];

/**
 * Urgence automatique (6.4) : créneau incomplet, ouvert aux candidatures et futur seulement.
 * Plus de 7 jours : recrutement en cours ; de 48 h à 7 jours : besoin ; moins de 48 h : urgent.
 * Places libres = calcul existant (affectations + propositions ouvertes). Aucun effet karma.
 */
export function slotUrgency(
  slot: { start: Date; open: boolean; free: number },
  now: Date,
): UrgencyKey | null {
  if (!slot.open || slot.free <= 0) return null;
  const lead = slot.start.getTime() - now.getTime();
  if (lead <= 0) return null;
  if (lead < 48 * HOUR) return 'urgent';
  if (lead <= 7 * DAY) return 'needed';
  return 'recruiting';
}

export const urgencyRank = (u: UrgencyKey | null): number =>
  u === 'urgent' ? 3 : u === 'needed' ? 2 : u === 'recruiting' ? 1 : 0;

export function maxUrgency(list: (UrgencyKey | null)[]): UrgencyKey | null {
  let best: UrgencyKey | null = null;
  for (const u of list) if (urgencyRank(u) > urgencyRank(best)) best = u;
  return best;
}

// ── Texte (6.3) ─────────────────────────────────────────────────────────────────────────────────

/** Minuscules, sans accents ni ponctuation, espaces simples. */
export function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'un',
  'une',
  'et',
  'en',
  'a',
  'au',
  'aux',
  'l',
  'd',
  'pour',
  'sur',
  'par',
  'avec',
]);

/** Mots de la requête (≤ 6), mots vides retirés sauf s'ils sont seuls. */
export function tokenize(raw: string): string[] {
  const words = normalizeText(raw).split(' ').filter(Boolean);
  const kept = words.filter((w) => !STOP_WORDS.has(w));
  return [...new Set(kept.length ? kept : words)].slice(0, 6);
}

/**
 * Distance de Damerau-Levenshtein restreinte (transpositions adjacentes), arrêt anticipé au-delà
 * de `max`.
 */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length;
  const m = b.length;
  let prev2: number[] = [];
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[m];
}

/** Tolérance : 1 faute de 4 à 7 lettres, 2 au-delà ; rien en dessous de 4 lettres. */
export function allowedTypos(word: string): number {
  if (word.length < 4) return 0;
  return word.length < 8 ? 1 : 2;
}

/**
 * Correction d'un mot inconnu d'après le vocabulaire réel (titres, associations, catalogues) :
 * mot le plus proche dans la tolérance, puis le plus fréquent. null si le mot est connu (ou
 * préfixe d'un mot connu) ou si rien n'est assez proche.
 */
export function correctWord(
  word: string,
  vocabulary: ReadonlyMap<string, number>,
): string | null {
  const max = allowedTypos(word);
  if (max === 0 || vocabulary.has(word)) return null;
  for (const known of vocabulary.keys())
    if (known.startsWith(word)) return null;
  let best: string | null = null;
  let bestDist = max + 1;
  let bestFreq = -1;
  for (const [known, freq] of vocabulary) {
    if (Math.abs(known.length - word.length) > max) continue;
    const d = editDistance(word, known, max);
    if (d < bestDist || (d === bestDist && freq > bestFreq)) {
      best = known;
      bestDist = d;
      bestFreq = freq;
    }
  }
  return bestDist <= max ? best : null;
}

/** Correspondance d'un mot dans un texte normalisé : début de mot (fort) ou sous-chaîne. */
export function wordMatch(token: string, normalized: string): 0 | 1 | 2 {
  if (!normalized) return 0;
  const idx = normalized.indexOf(token);
  if (idx < 0) return 0;
  if (idx === 0 || normalized[idx - 1] === ' ') return 2;
  // autre occurrence en début de mot ?
  return normalized.includes(` ${token}`) ? 2 : 1;
}

/** Valeur de requête en texte (chaîne, nombre ou première valeur d'une liste) ; sinon ''. */
export function asText(raw: unknown): string {
  const v: unknown = Array.isArray(raw) ? (raw as unknown[])[0] : raw;
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}
