// Résumé lisible des critères d'une recherche enregistrée (module pur, testé par `npm run test:unit`).
import type { SavedSearchAlert } from "../interfaces/Discovery.ts";

export type StoredCriteria = Record<string, string | string[]>;

export const PERIOD_LABELS: Record<string, string> = {
  today: "Aujourd'hui",
  tomorrow: "Demain",
  weekend: "Ce week-end",
  week: "Cette semaine",
  month: "Ce mois-ci",
  custom: "Dates personnalisées",
};
export const AVAILABILITY_LABELS: Record<string, string> = {
  available: "Places disponibles",
  waitlist: "Liste d'attente possible",
};
export const DURATION_LABELS: Record<string, string> = {
  lt2: "moins de 2 h",
  "2to4": "2 à 4 h",
  "4to8": "4 à 8 h",
  gt8: "plus de 8 h",
};
export const TIME_OF_DAY_LABELS: Record<string, string> = {
  morning: "matin",
  afternoon: "après-midi",
  evening: "soir",
  night: "nuit",
};
export const PHASE_LABELS: Record<string, string> = {
  before: "avant l'événement",
  during: "pendant l'événement",
  after: "après l'événement",
};
export const URGENCY_LABELS: Record<string, string> = {
  recruiting: "recrutement",
  needed: "besoin",
  urgent: "urgent",
};
export const PRACTICAL_LABELS: Record<string, string> = {
  meal: "repas",
  drinks: "boissons",
  parking: "parking",
  accessible: "accessible",
  training: "formation",
  equipment: "matériel fourni",
  transport: "transport",
  expenses: "frais remboursés",
};
export const SORT_LABELS: Record<string, string> = {
  relevance: "pertinence",
  distance: "distance",
  date: "date",
  newest: "nouveautés",
  seats: "places restantes",
  urgency: "urgence",
  compatibility: "compatibilité",
};
export const ALERT_LABELS: Record<SavedSearchAlert, string> = {
  off: "Désactivée",
  immediate: "Immédiate",
  daily: "Quotidienne",
  weekly: "Hebdomadaire",
};

/** Valeur multiple : tableau ou chaîne séparée par des virgules. */
export function listValue(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  const raw = Array.isArray(value) ? value : [value];
  return raw
    .flatMap((v) => String(v).split(","))
    .map((v) => v.trim())
    .filter(Boolean);
}

const single = (value: string | string[] | undefined): string => listValue(value)[0] ?? "";

function frDate(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : key;
}

const mapped = (values: string[], labels: Record<string, string>) => values.map((v) => labels[v] ?? v).join(", ");

/**
 * Libellés français des critères, dans l'ordre d'affichage. `categoryLabels` : identifiant
 * stable de catégorie → libellé (catalogue public) ; sans correspondance, l'identifiant est affiché.
 */
export function summarizeCriteria(
  criteria: StoredCriteria,
  options: { categoryLabels?: Record<string, string> } = {},
): string[] {
  const parts: string[] = [];
  const get = (key: string) => listValue(criteria[key]);

  if (single(criteria.mode) === "missions") parts.push("Missions");
  const q = single(criteria.q);
  if (q) parts.push(`« ${q} »`);

  const radius = single(criteria.radius);
  const place = single(criteria.place);
  if (single(criteria.bbox)) parts.push("Zone choisie sur la carte");
  else if (place) parts.push(radius ? `${place}, ${radius} km` : place);
  else if (single(criteria.lat) && single(criteria.lng)) {
    parts.push(radius ? `Autour d'une position, ${radius} km` : "Autour d'une position");
  }

  const period = single(criteria.period);
  if (period === "custom" || (!period && (criteria.from || criteria.to))) {
    const from = single(criteria.from);
    const to = single(criteria.to);
    parts.push(
      from && to
        ? `Du ${frDate(from)} au ${frDate(to)}`
        : from
          ? `À partir du ${frDate(from)}`
          : to
            ? `Jusqu'au ${frDate(to)}`
            : PERIOD_LABELS.custom,
    );
  } else if (period) parts.push(PERIOD_LABELS[period] ?? period);

  const types = get("types");
  if (types.length) parts.push(`Types : ${types.join(", ")}`);
  const domains = get("domains");
  if (domains.length) parts.push(`Domaines : ${domains.join(", ")}`);
  const categories = get("categories");
  if (categories.length) {
    parts.push(`Missions : ${categories.map((c) => options.categoryLabels?.[c] ?? c).join(", ")}`);
  }
  const skills = get("skills");
  if (skills.length) parts.push(`Compétences : ${skills.join(", ")}`);
  const orgs = get("organizations");
  if (orgs.length) parts.push(orgs.length === 1 ? "1 association" : `${orgs.length} associations`);

  const availability = single(criteria.availability);
  if (availability && availability !== "all") parts.push(AVAILABILITY_LABELS[availability] ?? availability);
  const duration = get("duration");
  if (duration.length) parts.push(`Durée : ${mapped(duration, DURATION_LABELS)}`);
  const timeOfDay = get("timeOfDay");
  if (timeOfDay.length) parts.push(`Moment : ${mapped(timeOfDay, TIME_OF_DAY_LABELS)}`);
  const phase = get("phase");
  if (phase.length) parts.push(`Phase : ${mapped(phase, PHASE_LABELS)}`);
  const urgency = get("urgency");
  if (urgency.length) parts.push(`Urgence : ${mapped(urgency, URGENCY_LABELS)}`);
  const practical = get("practical");
  if (practical.length) parts.push(`Pratique : ${mapped(practical, PRACTICAL_LABELS)}`);
  const sort = single(criteria.sort);
  if (sort) parts.push(`Tri : ${SORT_LABELS[sort] ?? sort}`);
  return parts;
}

/**
 * Query string de la page de recherche pour une recherche enregistrée (listes jointes par des
 * virgules, coordonnées arrondies à 2 décimales ; la pagination n'est jamais reprise).
 */
export function criteriaToSearchQuery(criteria: StoredCriteria, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (key === "page" || key === "limit") continue;
    const list = listValue(value);
    if (list.length === 0) continue;
    if (key === "lat" || key === "lng") {
      const n = Number(list[0]);
      if (Number.isFinite(n)) params.set(key, n.toFixed(2));
    } else params.set(key, list.join(","));
  }
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.toString();
}
