import { BadRequestException } from '@nestjs/common';
import {
  asText,
  DURATIONS,
  PERIODS,
  TIMES_OF_DAY,
  URGENCIES,
  parseIsoDay,
  periodRange,
  tokenize,
  type DurationKey,
  type PeriodKey,
  type Range,
  type TimeOfDayKey,
  type UrgencyKey,
} from './discovery-rules';
import {
  boundingBox,
  isValidLatLng,
  parseBBox,
  roundCoord,
  type BBox,
  type LatLng,
} from './geo';
import { PRACTICAL_FLAGS, type PracticalFlag } from './practical-info';

/**
 * Critères de recherche (6.4) : lus depuis la query string, ou depuis le JSON d'une recherche
 * enregistrée (mêmes clés). Les périodes relatives restent symboliques dans le JSON et sont
 * recalculées à chaque exécution. Coordonnées arrondies à 2 décimales (≈ 1 km) dès la lecture :
 * aucune position exacte ne circule au-delà du contrôleur.
 */
export const PHASES = ['before', 'during', 'after'] as const;
export type PhaseKey = (typeof PHASES)[number];
export const SORTS = [
  'relevance',
  'distance',
  'date',
  'newest',
  'seats',
  'urgency',
  'compatibility',
] as const;
export type SortKey = (typeof SORTS)[number];
export const AVAILABILITIES = ['all', 'available', 'waitlist'] as const;
export type AvailabilityKey = (typeof AVAILABILITIES)[number];
export const RADII = [5, 10, 20, 50, 100] as const;
export const MAX_RADIUS_KM = 200;
export const PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

export interface Criteria {
  mode: 'events' | 'missions';
  q: string;
  tokens: string[];
  center: LatLng | null;
  radiusKm: number | null;
  place: string | null;
  /** Zone géographique : cercle (centre + rayon) ou rectangle « rechercher dans cette zone » */
  area: BBox | null;
  bboxOnly: boolean;
  period: PeriodKey | null;
  range: Range | null;
  from: string | null;
  to: string | null;
  types: string[];
  domains: string[];
  categories: string[];
  skills: string[];
  organizations: number[];
  availability: AvailabilityKey;
  duration: DurationKey[];
  timeOfDay: TimeOfDayKey[];
  phase: PhaseKey[];
  urgency: UrgencyKey[];
  practical: PracticalFlag[];
  sort: SortKey | null;
  page: number;
  limit: number;
}

const bad = (message: string): never => {
  throw new BadRequestException(message);
};

function list(raw: unknown, max = 30, maxLen = 100): string[] {
  if (raw === undefined || raw === null || raw === '') return [];
  const values = (Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => String(v).split(','))
    .map((v) => v.trim())
    .filter(Boolean);
  if (values.length > max) bad('Trop de valeurs de filtre');
  if (values.some((v) => v.length > maxLen))
    bad('Valeur de filtre trop longue');
  return [...new Set(values)];
}

function enumList<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  name: string,
): T[] {
  const values = list(raw, allowed.length);
  for (const v of values)
    if (!(allowed as readonly string[]).includes(v))
      bad(`Filtre « ${name} » invalide`);
  return values as T[];
}

function one<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  name: string,
): T | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const v = String(Array.isArray(raw) ? raw[0] : raw);
  if (!(allowed as readonly string[]).includes(v))
    bad(`Paramètre « ${name} » invalide`);
  return v as T;
}

function num(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isFinite(n) ? n : null;
}

/** Lecture et validation de critères bruts (query string ou JSON enregistré). */
export function parseCriteria(
  raw: Record<string, unknown>,
  now = new Date(),
): Criteria {
  const q = asText(raw.q).trim();
  if (q.length > 120) bad('Recherche trop longue (120 caractères)');

  // Localisation : rectangle prioritaire, sinon centre + rayon
  let center: LatLng | null = null;
  let radiusKm: number | null = null;
  let area: BBox | null = null;
  let bboxOnly = false;
  if (raw.bbox) {
    area = parseBBox(asText(raw.bbox));
    if (!area) bad('Zone invalide');
    bboxOnly = true;
  }
  const lat = num(raw.lat);
  const lng = num(raw.lng);
  if (lat !== null || lng !== null) {
    if (!isValidLatLng(lat, lng)) bad('Coordonnées invalides');
    center = { lat: roundCoord(lat!), lng: roundCoord(lng!) };
    if (!bboxOnly) {
      radiusKm = num(raw.radius) ?? 20;
      if (radiusKm < 1 || radiusKm > MAX_RADIUS_KM)
        bad('Rayon invalide (1 à 200 km)');
      area = boundingBox(center, radiusKm);
    }
  }

  const period = one(raw.period, PERIODS, 'period');
  const from = asText(raw.from) || null;
  const to = asText(raw.to) || null;
  if ((from && !parseIsoDay(from)) || (to && !parseIsoDay(to)))
    bad('Date invalide (AAAA-MM-JJ)');
  const range = period
    ? periodRange(period, now, { from: from ?? undefined, to: to ?? undefined })
    : null;
  if (period === 'custom' && !range) bad('Dates libres invalides');

  const organizations = list(raw.organizations, 30).map((v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) bad('Association invalide');
    return n;
  });

  const page = Math.max(1, Math.floor(num(raw.page) ?? 1));
  if (page > 500) bad('Page invalide');
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(num(raw.limit) ?? PAGE_SIZE)),
  );

  return {
    mode: one(raw.mode, ['events', 'missions'] as const, 'mode') ?? 'events',
    q,
    tokens: q ? tokenize(q) : [],
    center,
    radiusKm,
    place: asText(raw.place).slice(0, 120) || null,
    area,
    bboxOnly,
    period,
    range,
    from,
    to,
    types: list(raw.types),
    domains: list(raw.domains),
    categories: list(raw.categories),
    skills: list(raw.skills),
    organizations,
    availability:
      one(raw.availability, AVAILABILITIES, 'availability') ?? 'all',
    duration: enumList(raw.duration, DURATIONS, 'duration'),
    timeOfDay: enumList(raw.timeOfDay, TIMES_OF_DAY, 'timeOfDay'),
    phase: enumList(raw.phase, PHASES, 'phase'),
    urgency: enumList(raw.urgency, URGENCIES, 'urgency'),
    practical: enumList(raw.practical, PRACTICAL_FLAGS, 'practical'),
    sort: one(raw.sort, SORTS, 'sort'),
    page,
    limit,
  };
}

/**
 * Critères à enregistrer (recherche enregistrée) : uniquement les clés connues, valeurs validées,
 * coordonnées arrondies, sans pagination. Périodes relatives conservées sous forme symbolique.
 */
export function storableCriteria(
  raw: Record<string, unknown>,
): Record<string, string | string[]> {
  const c = parseCriteria(raw);
  const out: Record<string, string | string[]> = { mode: c.mode };
  if (c.q) out.q = c.q;
  if (c.center) {
    out.lat = String(c.center.lat);
    out.lng = String(c.center.lng);
    if (c.radiusKm) out.radius = String(c.radiusKm);
  }
  if (c.bboxOnly && c.area)
    out.bbox = [c.area.minLng, c.area.minLat, c.area.maxLng, c.area.maxLat]
      .map((v) => String(roundCoord(v, 3)))
      .join(',');
  if (c.place) out.place = c.place;
  if (c.period) out.period = c.period;
  if (c.period === 'custom') {
    if (c.from) out.from = c.from;
    if (c.to) out.to = c.to;
  }
  const lists = {
    types: c.types,
    domains: c.domains,
    categories: c.categories,
    skills: c.skills,
    organizations: c.organizations.map(String),
    duration: c.duration,
    timeOfDay: c.timeOfDay,
    phase: c.phase,
    urgency: c.urgency,
    practical: c.practical,
  };
  for (const [k, v] of Object.entries(lists)) if (v.length) out[k] = v;
  if (c.availability !== 'all') out.availability = c.availability;
  if (c.sort) out.sort = c.sort;
  return out;
}

/** Vrai si un critère porte sur la mission ou le créneau (règle du même créneau, 6.4). */
export function hasSlotCriteria(c: Criteria): boolean {
  return (
    c.categories.length > 0 ||
    c.skills.length > 0 ||
    c.availability !== 'all' ||
    c.duration.length > 0 ||
    c.timeOfDay.length > 0 ||
    c.phase.length > 0 ||
    c.urgency.length > 0 ||
    c.practical.length > 0
  );
}
