/**
 * Critères de recherche ⇄ URL (lot 8). Fonctions PURES : aucune dépendance au navigateur.
 * Listes jointes par des virgules ; coordonnées arrondies à 2 décimales (jamais de GPS exact dans
 * l'URL) ; `page` retiré dès qu'un filtre change.
 */
import type { SearchCriteria } from "../interfaces/Discovery.ts";

const TEXT_KEYS = ["q", "place", "bbox", "from", "to"] as const;
const ENUM_KEYS = ["mode", "period", "availability", "sort"] as const;
const LIST_KEYS = ["types", "domains", "categories", "skills", "duration", "timeOfDay", "phase", "urgency", "practical"] as const;

const MODES = ["events", "missions"];
const PERIODS = ["today", "tomorrow", "weekend", "week", "month", "custom"];
const AVAILABILITIES = ["all", "available", "waitlist"];
const SORTS = ["relevance", "distance", "date", "newest", "seats", "urgency", "compatibility"];
const ENUM_VALUES: Record<(typeof ENUM_KEYS)[number], string[]> = {
  mode: MODES,
  period: PERIODS,
  availability: AVAILABILITIES,
  sort: SORTS,
};
const LIST_VALUES: Partial<Record<(typeof LIST_KEYS)[number], string[]>> = {
  duration: ["lt2", "2to4", "4to8", "gt8"],
  timeOfDay: ["morning", "afternoon", "evening", "night"],
  phase: ["before", "during", "after"],
  urgency: ["recruiting", "needed", "urgent"],
  practical: ["meal", "drinks", "parking", "accessible", "training", "equipment", "transport", "expenses"],
};

/** Clés qui sont des FILTRES (tout changement revient à la page 1). */
export const FILTER_KEYS = [
  "q", "lat", "lng", "radius", "place", "bbox", "period", "from", "to", "types", "domains", "categories", "skills",
  "organizations", "availability", "duration", "timeOfDay", "phase", "urgency", "practical",
] as const;

/** Arrondi à 2 décimales (≈ 1 km). */
export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

function splitList(raw: string[]): string[] {
  const out: string[] = [];
  for (const chunk of raw) {
    for (const part of chunk.split(",")) {
      const value = part.trim();
      if (value && !out.includes(value)) out.push(value);
    }
  }
  return out;
}

function finite(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Lit l'URL ; toute valeur inconnue ou hors bornes est ignorée. */
export function parseCriteria(params: URLSearchParams): SearchCriteria {
  const c: Record<string, unknown> = {};
  for (const key of TEXT_KEYS) {
    const value = params.get(key)?.trim();
    if (value) c[key] = key === "q" ? value.slice(0, 120) : value;
  }
  for (const key of ENUM_KEYS) {
    const value = params.get(key);
    if (value && ENUM_VALUES[key].includes(value)) c[key] = value;
  }
  for (const key of LIST_KEYS) {
    let values = splitList(params.getAll(key));
    const allowed = LIST_VALUES[key];
    if (allowed) values = values.filter((v) => allowed.includes(v));
    if (values.length) c[key] = values;
  }
  const orgs = splitList(params.getAll("organizations"))
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  if (orgs.length) c.organizations = orgs;

  const lat = finite(params.get("lat"));
  const lng = finite(params.get("lng"));
  if (lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    c.lat = roundCoord(lat);
    c.lng = roundCoord(lng);
  }
  const radius = finite(params.get("radius"));
  if (radius !== undefined && radius >= 1 && radius <= 200) c.radius = Math.round(radius);
  const page = finite(params.get("page"));
  if (page !== undefined && page >= 1) c.page = Math.floor(page);
  const result = c as SearchCriteria;
  // Une zone remplace le centre et le rayon
  if (result.bbox) {
    delete result.lat;
    delete result.lng;
    delete result.radius;
  }
  // Dates libres sans période personnalisée : ignorées
  if (result.period !== "custom") {
    delete result.from;
    delete result.to;
  }
  return result;
}

/** Écrit les critères (valeurs par défaut omises : mode events, availability all). */
export function serializeCriteria(criteria: SearchCriteria): URLSearchParams {
  const params = new URLSearchParams();
  const c = criteria;
  if (c.mode && c.mode !== "events") params.set("mode", c.mode);
  if (c.q?.trim()) params.set("q", c.q.trim().slice(0, 120));
  if (c.bbox) {
    params.set("bbox", c.bbox);
  } else if (typeof c.lat === "number" && typeof c.lng === "number") {
    params.set("lat", roundCoord(c.lat).toFixed(2));
    params.set("lng", roundCoord(c.lng).toFixed(2));
    if (c.radius) params.set("radius", String(c.radius));
  }
  if (c.place) params.set("place", c.place);
  if (c.period) {
    params.set("period", c.period);
    if (c.period === "custom") {
      if (c.from) params.set("from", c.from);
      if (c.to) params.set("to", c.to);
    }
  }
  for (const key of LIST_KEYS) {
    const list = c[key as keyof SearchCriteria] as string[] | undefined;
    if (list?.length) params.set(key, list.join(","));
  }
  if (c.organizations?.length) params.set("organizations", c.organizations.join(","));
  if (c.availability && c.availability !== "all") params.set("availability", c.availability);
  if (c.sort) params.set("sort", c.sort);
  if (c.page && c.page > 1) params.set("page", String(c.page));
  return params;
}

/** Applique une modification ; `page` repart à 1 sauf si la modification porte sur `page` seul. */
export function patchCriteria(current: SearchCriteria, patch: Partial<SearchCriteria>): SearchCriteria {
  const next: SearchCriteria = { ...current, ...patch };
  for (const key of Object.keys(patch) as (keyof SearchCriteria)[]) {
    if (patch[key] === undefined) delete next[key];
  }
  if (!("page" in patch)) delete next.page;
  if (patch.bbox) {
    delete next.lat;
    delete next.lng;
    delete next.radius;
  }
  if (patch.lat !== undefined && patch.lng !== undefined) delete next.bbox;
  return next;
}

/** Critères d'une même recherche, hors pagination (clé de cache stable). */
export function criteriaKey(criteria: SearchCriteria): string {
  return serializeCriteria({ ...criteria, page: undefined }).toString();
}

/** Nombre de filtres actifs (hors mode, tri, page). */
export function countFilters(criteria: SearchCriteria): number {
  return filterEntries(criteria).length;
}

export interface FilterEntry {
  /** Identifiant unique de la puce */
  id: string;
  /** Famille de filtre (clé de critère) */
  key: (typeof FILTER_KEYS)[number];
  /** Valeur retirée par la puce (liste) ou undefined (valeur simple) */
  value?: string | number;
}

/** Un élément par valeur de filtre actif (listes éclatées). Le lieu et son rayon forment une seule entrée. */
export function filterEntries(c: SearchCriteria): FilterEntry[] {
  const out: FilterEntry[] = [];
  if (c.q) out.push({ id: "q", key: "q" });
  if (c.bbox) out.push({ id: "bbox", key: "bbox" });
  else if (typeof c.lat === "number" && typeof c.lng === "number") out.push({ id: "place", key: "place" });
  if (c.period) out.push({ id: "period", key: "period" });
  const lists: [(typeof FILTER_KEYS)[number], (string | number)[] | undefined][] = [
    ["types", c.types], ["domains", c.domains], ["categories", c.categories], ["skills", c.skills],
    ["organizations", c.organizations], ["duration", c.duration], ["timeOfDay", c.timeOfDay],
    ["phase", c.phase], ["urgency", c.urgency], ["practical", c.practical],
  ];
  for (const [key, values] of lists) for (const value of values ?? []) out.push({ id: `${key}:${value}`, key, value });
  if (c.availability && c.availability !== "all") out.push({ id: "availability", key: "availability" });
  return out;
}

/** Retire une entrée de filtre. */
export function removeFilter(c: SearchCriteria, entry: FilterEntry): SearchCriteria {
  const next: SearchCriteria = { ...c };
  delete next.page;
  switch (entry.key) {
    case "q":
      delete next.q;
      break;
    case "bbox":
      delete next.bbox;
      break;
    case "place":
    case "lat":
    case "lng":
    case "radius":
      delete next.lat;
      delete next.lng;
      delete next.radius;
      delete next.place;
      break;
    case "period":
    case "from":
    case "to":
      delete next.period;
      delete next.from;
      delete next.to;
      break;
    case "availability":
      delete next.availability;
      break;
    default: {
      const key = entry.key as "types";
      const list = (next[key] as (string | number)[] | undefined)?.filter((v) => v !== entry.value);
      if (list && list.length) (next as Record<string, unknown>)[key] = list;
      else delete next[key];
    }
  }
  return next;
}

/** Réinitialise tous les filtres en gardant mode et tri. */
export function resetFilters(c: SearchCriteria): SearchCriteria {
  const next: SearchCriteria = {};
  if (c.mode) next.mode = c.mode;
  if (c.sort) next.sort = c.sort;
  return next;
}

/** Critères d'une recherche enregistrée (sans page ni tri vide) → objet JSON simple. */
export function criteriaToSaved(c: SearchCriteria): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  const params = serializeCriteria({ ...c, page: undefined });
  for (const [key, value] of params.entries()) {
    out[key] = (LIST_KEYS as readonly string[]).includes(key) || key === "organizations" ? value.split(",") : value;
  }
  return out;
}

/** Inverse de `criteriaToSaved` / paramètres `seeAll` : objet → critères. */
export function criteriaFromRecord(record: Record<string, string | string[] | null | undefined>): SearchCriteria {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    if (value === null || value === undefined) continue;
    params.set(key, Array.isArray(value) ? value.join(",") : value);
  }
  return parseCriteria(params);
}

/** URL `/recherche?…` pour des critères (bouton « Voir tout »). */
export function searchUrl(seeAll: Record<string, string>): string {
  const qs = serializeCriteria(criteriaFromRecord(seeAll)).toString();
  return qs ? `/recherche?${qs}` : "/recherche";
}

/** Durée max ou min : libellé des filtres (puces). */
export const DURATION_LABELS: Record<string, string> = {
  lt2: "Moins de 2 h", "2to4": "2 à 4 h", "4to8": "4 à 8 h", gt8: "Plus de 8 h",
};
export const TIME_LABELS: Record<string, string> = {
  morning: "Matin (6 h – 12 h)", afternoon: "Après-midi (12 h – 18 h)", evening: "Soirée (18 h – 22 h)", night: "Nuit (22 h – 6 h)",
};
export const PHASE_LABELS: Record<string, string> = { before: "Avant l'événement", during: "Pendant", after: "Après" };
export const URGENCY_LABELS: Record<string, string> = {
  recruiting: "En recrutement", needed: "Besoin proche (2 à 7 jours)", urgent: "Urgent (moins de 48 h)",
};
export const PRACTICAL_LABELS: Record<string, string> = {
  meal: "Repas fourni", drinks: "Boissons fournies", parking: "Parking", accessible: "Accessible PMR",
  training: "Formation fournie", equipment: "Matériel fourni", transport: "Transport", expenses: "Frais remboursés",
};
export const PERIOD_LABELS: Record<string, string> = {
  today: "Aujourd'hui", tomorrow: "Demain", weekend: "Ce week-end", week: "Cette semaine", month: "Ce mois-ci", custom: "Dates choisies",
};
export const AVAILABILITY_LABELS: Record<string, string> = {
  all: "Toutes", available: "Places disponibles", waitlist: "Liste d'attente possible",
};
export const SORT_LABELS: Record<string, string> = {
  relevance: "Pertinence", distance: "Distance", date: "Date", newest: "Nouveautés", seats: "Places libres",
  urgency: "Urgence", compatibility: "Compatibilité",
};

/** Critères mémorisables localement : jamais de lieu, de zone ni de page (aucune coordonnée stockée). */
export function stripForStorage(c: SearchCriteria): SearchCriteria {
  const next: SearchCriteria = { ...c };
  delete next.lat;
  delete next.lng;
  delete next.radius;
  delete next.place;
  delete next.bbox;
  delete next.page;
  return next;
}

/** Applique les paramètres d'une suggestion d'élargissement (`null` = retirer la clé). */
export function applyParams(c: SearchCriteria, params: Record<string, string | null>): SearchCriteria {
  const merged = serializeCriteria({ ...c, page: undefined });
  for (const [key, value] of Object.entries(params)) {
    if (value === null) {
      merged.delete(key);
      if (key === "lat" || key === "lng") {
        merged.delete("lat");
        merged.delete("lng");
        merged.delete("radius");
        merged.delete("place");
      }
    } else merged.set(key, value);
  }
  return parseCriteria(merged);
}
