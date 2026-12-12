/**
 * Recommandations déterministes, sans IA (6.13). Poids : proximité TRÈS importante ; types et
 * catégories préférés, associations suivies IMPORTANTS ; compétences, favoris, participations
 * précédentes, recherches enregistrées, date et urgence de poids MOYEN ; domaines préférés
 * utilisables. JAMAIS de karma, d'évaluation ni de refus automatique : le score ne sert qu'à
 * ordonner des propositions. Poids réglables ici (tests de calibrage dans le fichier .spec).
 */
import type { Hit } from './discovery-engine';
import { haversineKm, type LatLng } from './geo';

export const WEIGHTS = {
  proximity: 40,
  preferredType: 20,
  preferredCategory: 20,
  followed: 20,
  skill: 10,
  favoriteSimilar: 8,
  pastParticipation: 8,
  savedSearch: 8,
  preferredDomain: 6,
  soon: 5,
  urgent: 8,
  needed: 5,
} as const;

export interface PersonalProfile {
  userId: number;
  location: (LatLng & { radiusKm: number }) | null;
  preferredTypes: Set<string>;
  preferredCategories: Set<string>;
  followedOrgs: Set<number>;
  skills: Set<string>;
  favoriteEvents: Set<number>;
  favoriteSlots: Set<number>;
  favoriteTypes: Set<string>;
  favoriteOrgs: Set<number>;
  pastTypes: Set<string>;
  pastOrgs: Set<number>;
  savedTypes: Set<string>;
  savedCategories: Set<string>;
  savedWords: Set<string>;
  /** Événements où le compte est déjà candidat ou affecté (exclus des recommandations) */
  engagedEvents: Set<number>;
  /** Aucune préférence, favori, suivi ni historique : repli public */
  isNew: boolean;
}

const any = <T>(values: Iterable<T>, set: Set<T>) => {
  for (const v of values) if (set.has(v)) return true;
  return false;
};

export function hitCategories(h: Hit): string[] {
  if (h.kind === 'slot') return h.view.task.categories;
  const views = h.matched.length ? h.matched : h.slots;
  return [...new Set(views.flatMap((v) => v.task.categories))];
}

export function hitSkills(h: Hit): string[] {
  if (h.kind === 'slot') return h.view.task.skills;
  const views = h.matched.length ? h.matched : h.slots;
  return [...new Set(views.flatMap((v) => v.task.skills))];
}

export function recommendationScore(
  h: Hit,
  p: PersonalProfile,
  now: Date,
): number {
  const c = h.candidate;
  let score = 0;
  if (p.location) {
    const place = h.kind === 'slot' ? h.view.place : c.place;
    if (place) {
      const d = haversineKm(p.location, place);
      const reach = Math.max(p.location.radiusKm * 2, 30);
      score += WEIGHTS.proximity * Math.max(0, 1 - d / reach);
    }
  }
  if (any(c.types, p.preferredTypes)) score += WEIGHTS.preferredType;
  if (any(c.orgDomains, p.preferredTypes)) score += WEIGHTS.preferredDomain;
  const categories = hitCategories(h);
  if (any(categories, p.preferredCategories))
    score += WEIGHTS.preferredCategory;
  if (c.organization && p.followedOrgs.has(c.organization.id))
    score += WEIGHTS.followed;
  if (any(hitSkills(h), p.skills)) score += WEIGHTS.skill;
  if (
    any(c.types, p.favoriteTypes) ||
    (c.organization && p.favoriteOrgs.has(c.organization.id))
  )
    score += WEIGHTS.favoriteSimilar;
  if (
    any(c.types, p.pastTypes) ||
    (c.organization && p.pastOrgs.has(c.organization.id))
  )
    score += WEIGHTS.pastParticipation;
  if (
    any(c.types, p.savedTypes) ||
    any(categories, p.savedCategories) ||
    [...p.savedWords].some((w) => c.nameN.includes(w))
  )
    score += WEIGHTS.savedSearch;
  const lead = h.dateKey - now.getTime();
  if (lead >= 0 && lead <= 14 * 86_400_000) score += WEIGHTS.soon;
  if (h.urgency === 'urgent') score += WEIGHTS.urgent;
  else if (h.urgency === 'needed') score += WEIGHTS.needed;
  return Math.round(score * 10) / 10;
}

/**
 * Diversification d'une section (6.13) : au plus `perOrg` éléments par association et `perType`
 * par type d'événement, et un même événement au plus `maxRepeat` fois sur l'ensemble des sections
 * déjà composées (`seen`). Les éléments écartés complètent la fin si la section reste courte.
 */
export function diversify<H extends Hit>(
  hits: H[],
  limit: number,
  seen: Map<number, number>,
  options: {
    perOrg?: number;
    perType?: number;
    maxRepeat?: number;
    exempt?: boolean;
  } = {},
): H[] {
  const { perOrg = 3, perType = 5, maxRepeat = 2, exempt = false } = options;
  const out: H[] = [];
  const orgCount = new Map<number, number>();
  const typeCount = new Map<string, number>();
  const usedEvents = new Set<number>();
  for (const h of hits) {
    if (out.length >= limit) break;
    const id = h.candidate.id;
    if (!exempt && (seen.get(id) ?? 0) >= maxRepeat) continue;
    if (h.kind === 'slot' && usedEvents.has(id) && !exempt) continue; // une mission par événement
    const org = h.candidate.organization?.id;
    const type = h.candidate.types[0];
    if (!exempt) {
      if (org !== undefined && (orgCount.get(org) ?? 0) >= perOrg) continue;
      if (type && (typeCount.get(type) ?? 0) >= perType) continue;
    }
    out.push(h);
    usedEvents.add(id);
    if (org !== undefined) orgCount.set(org, (orgCount.get(org) ?? 0) + 1);
    if (type) typeCount.set(type, (typeCount.get(type) ?? 0) + 1);
  }
  for (const h of out)
    seen.set(h.candidate.id, (seen.get(h.candidate.id) ?? 0) + 1);
  return out;
}
