/**
 * Moteur de recherche en mémoire (lot 8, 6.3 / 6.4 / 6.15) appliqué aux candidats présélectionnés
 * par SQL (`CandidateLoader`). Pur : aucune dépendance Prisma, testable unitairement.
 *
 * - ET entre familles de filtres, OU dans une famille ;
 * - les critères de mission / créneau (catégorie, compétence, places, durée, horaires, phase,
 *   urgence, informations pratiques, période, lieu) sont satisfaits par UN MÊME créneau éligible ;
 * - le lieu d'un créneau = adresse spécifique de la mission, sinon celle de l'événement ;
 * - un mot trouvé dans une mission permet de trouver son événement.
 */
import {
  durationBucket,
  maxUrgency,
  overlaps,
  slotUrgency,
  timeOfDay,
  urgencyRank,
  wordMatch,
  type UrgencyKey,
} from './discovery-rules';
import { haversineKm, inBBox, type LatLng } from './geo';
import {
  effectivePractical,
  practicalMatches,
  type PracticalInfo,
} from './practical-info';
import {
  hasSlotCriteria,
  type Criteria,
  type PhaseKey,
} from './search-criteria';

export interface Place extends LatLng {
  city: string | null;
  addressId: number;
}

export interface CandidateSlot {
  id: number;
  start: Date;
  end: Date;
  capacity: number;
  open: boolean;
  /** Places libres : capacité − affectations − propositions ouvertes (calcul existant) */
  free: number;
}

export interface CandidateTask {
  id: number;
  name: string;
  description: string;
  phase: PhaseKey;
  categories: string[];
  skills: string[];
  practical: PracticalInfo;
  /** Adresse spécifique de la mission (null = celle de l'événement) */
  place: Place | null;
  slots: CandidateSlot[];
  /** Textes normalisés */
  nameN: string;
  descN: string;
  categoriesN: string;
  skillsN: string;
}

export interface Candidate {
  id: number;
  name: string;
  demo?: boolean;
  status: string;
  start: Date | null;
  end: Date | null;
  timezone: string;
  publishedAt: Date | null;
  organization: { id: number; name: string } | null;
  orgDomains: string[];
  types: string[];
  practical: PracticalInfo;
  place: Place | null;
  tasks: CandidateTask[];
  nameN: string;
  descN: string;
  orgN: string;
  typesN: string;
}

/** Créneau éligible (futur, non annulé) enrichi pour l'évaluation. */
export interface SlotView {
  slot: CandidateSlot;
  task: CandidateTask;
  place: Place | null;
  availability: 'open' | 'full' | 'closed';
  urgency: UrgencyKey | null;
  practical: PracticalInfo;
}

export interface EventHit {
  kind: 'event';
  candidate: Candidate;
  slots: SlotView[];
  matched: SlotView[];
  distanceKm: number | null;
  dateKey: number;
  relevance: number;
  urgency: UrgencyKey | null;
  freeSeats: number;
  /** Score de compatibilité (connecté), renseigné par l'appelant */
  score?: number;
}

export interface SlotHit {
  kind: 'slot';
  candidate: Candidate;
  view: SlotView;
  distanceKm: number | null;
  dateKey: number;
  relevance: number;
  urgency: UrgencyKey | null;
  freeSeats: number;
  score?: number;
}

export type Hit = EventHit | SlotHit;

export interface EvaluationResult<H extends Hit = Hit> {
  hits: H[];
  /** Résultats exclus faute de coordonnées alors qu'une zone est demandée */
  unlocated: number;
}

/** Variantes d'un mot de la requête : le mot saisi, puis sa correction éventuelle (poids 0,8). */
export type TokenVariants = { word: string; weight: number }[];

export function slotViews(c: Candidate, now: Date): SlotView[] {
  const views: SlotView[] = [];
  for (const task of c.tasks)
    for (const slot of task.slots) {
      if (slot.start.getTime() <= now.getTime()) continue;
      views.push({
        slot,
        task,
        place: task.place ?? c.place,
        availability: !slot.open ? 'closed' : slot.free > 0 ? 'open' : 'full',
        urgency: slotUrgency(slot, now),
        practical: effectivePractical(c.practical, task.practical),
      });
    }
  return views.sort(
    (a, b) =>
      a.slot.start.getTime() - b.slot.start.getTime() || a.slot.id - b.slot.id,
  );
}

const W = {
  name: 10,
  org: 6,
  type: 5,
  taskName: 6,
  category: 4,
  skill: 3,
  desc: 1,
  taskDesc: 1,
};

function fieldScore(word: string, text: string, weight: number) {
  const m = wordMatch(word, text);
  return m === 2 ? weight : m === 1 ? weight * 0.6 : 0;
}

function eventTokenScore(c: Candidate, word: string) {
  return Math.max(
    fieldScore(word, c.nameN, W.name),
    fieldScore(word, c.orgN, W.org),
    fieldScore(word, c.typesN, W.type),
    fieldScore(word, c.descN, W.desc),
  );
}

function taskTokenScore(t: CandidateTask, word: string) {
  return Math.max(
    fieldScore(word, t.nameN, W.taskName),
    fieldScore(word, t.categoriesN, W.category),
    fieldScore(word, t.skillsN, W.skill),
    fieldScore(word, t.descN, W.taskDesc),
  );
}

/**
 * Score textuel : chaque mot (une de ses variantes) doit être trouvé dans l'événement ou dans la
 * mission donnée (ou l'une des missions si `task` est absent). 0 = non trouvé.
 */
export function textScore(
  c: Candidate,
  tokens: TokenVariants[],
  task: CandidateTask | null | 'any',
): number {
  if (!tokens.length) return 1;
  let total = 0;
  for (const variants of tokens) {
    let best = 0;
    for (const { word, weight } of variants) {
      let s = eventTokenScore(c, word);
      if (task === 'any')
        for (const t of c.tasks) s = Math.max(s, taskTokenScore(t, word));
      else if (task) s = Math.max(s, taskTokenScore(task, word));
      best = Math.max(best, s * weight);
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

function inArea(p: Place | null, criteria: Criteria): boolean {
  if (!criteria.area) return true;
  if (!p) return false;
  if (!inBBox(p, criteria.area)) return false;
  if (criteria.center && criteria.radiusKm && !criteria.bboxOnly)
    return haversineKm(criteria.center, p) <= criteria.radiusKm;
  return true;
}

function eventLevelOk(c: Candidate, criteria: Criteria) {
  if (criteria.types.length && !c.types.some((t) => criteria.types.includes(t)))
    return false;
  if (
    criteria.domains.length &&
    !c.orgDomains.some((d) => criteria.domains.includes(d))
  )
    return false;
  if (
    criteria.organizations.length &&
    !(c.organization && criteria.organizations.includes(c.organization.id))
  )
    return false;
  return true;
}

/** Critères de créneau, hors texte et lieu. */
function slotOk(v: SlotView, c: Candidate, criteria: Criteria): boolean {
  if (
    criteria.categories.length &&
    !v.task.categories.some((x) => criteria.categories.includes(x))
  )
    return false;
  if (
    criteria.skills.length &&
    !v.task.skills.some((x) => criteria.skills.includes(x))
  )
    return false;
  if (criteria.availability === 'available' && v.availability !== 'open')
    return false;
  if (criteria.availability === 'waitlist' && v.availability !== 'full')
    return false;
  if (
    criteria.duration.length &&
    !criteria.duration.includes(durationBucket(v.slot.start, v.slot.end))
  )
    return false;
  if (
    criteria.timeOfDay.length &&
    !criteria.timeOfDay.includes(timeOfDay(v.slot.start, c.timezone))
  )
    return false;
  if (criteria.phase.length && !criteria.phase.includes(v.task.phase))
    return false;
  if (
    criteria.urgency.length &&
    !(v.urgency && criteria.urgency.includes(v.urgency))
  )
    return false;
  if (
    criteria.practical.length &&
    !practicalMatches(v.practical, criteria.practical)
  )
    return false;
  if (criteria.range && !overlaps(v.slot.start, v.slot.end, criteria.range))
    return false;
  return true;
}

function distanceOf(
  center: LatLng | null,
  places: (Place | null)[],
): number | null {
  if (!center) return null;
  let best: number | null = null;
  for (const p of places) {
    if (!p) continue;
    const d = haversineKm(center, p);
    if (best === null || d < best) best = d;
  }
  return best === null ? null : Math.round(best * 10) / 10;
}

const located = (c: Candidate) => !!c.place || c.tasks.some((t) => !!t.place);

export function evaluate(
  candidates: Candidate[],
  criteria: Criteria,
  tokens: TokenVariants[],
  now: Date,
): EvaluationResult {
  const slotCriteria = hasSlotCriteria(criteria);
  const hits: Hit[] = [];
  let unlocated = 0;
  // Centre de distance : centre choisi, sinon centre du rectangle (« dans cette zone »)
  const center =
    criteria.center ??
    (criteria.area
      ? {
          lat: (criteria.area.minLat + criteria.area.maxLat) / 2,
          lng: (criteria.area.minLng + criteria.area.maxLng) / 2,
        }
      : null);

  for (const c of candidates) {
    if (!eventLevelOk(c, criteria)) continue;
    const views = slotViews(c, now);
    // Texte + critères de créneau + période, sans le lieu (sert aussi au décompte des non localisables)
    const slotPass = (v: SlotView) =>
      slotOk(v, c, criteria) && textScore(c, tokens, v.task) > 0;

    if (criteria.mode === 'missions') {
      for (const v of views) {
        if (!slotPass(v)) continue;
        if (criteria.area && !v.place) {
          unlocated++;
          continue;
        }
        if (!inArea(v.place, criteria)) continue;
        hits.push({
          kind: 'slot',
          candidate: c,
          view: v,
          distanceKm: distanceOf(center, [v.place]),
          dateKey: v.slot.start.getTime(),
          relevance: textScore(c, tokens, v.task),
          urgency: v.urgency,
          freeSeats: v.availability === 'open' ? v.slot.free : 0,
        });
      }
      continue;
    }

    let matched: SlotView[];
    if (slotCriteria) {
      const pass = views.filter(slotPass);
      if (!pass.length) continue;
      if (criteria.area && !pass.some((v) => v.place)) {
        unlocated++;
        continue;
      }
      matched = pass.filter((v) => inArea(v.place, criteria));
      if (!matched.length) continue;
    } else {
      if (textScore(c, tokens, 'any') === 0) continue;
      const periodSlots = criteria.range
        ? views.filter((v) =>
            overlaps(v.slot.start, v.slot.end, criteria.range!),
          )
        : views;
      if (
        criteria.range &&
        !periodSlots.length &&
        !overlaps(c.start, c.end, criteria.range)
      )
        continue;
      if (criteria.area) {
        if (!located(c)) {
          unlocated++;
          continue;
        }
        const zoneSlots = periodSlots.filter((v) => inArea(v.place, criteria));
        const eventInZone =
          inArea(c.place, criteria) &&
          (!criteria.range || overlaps(c.start, c.end, criteria.range));
        if (!zoneSlots.length && !eventInZone) continue;
        matched = zoneSlots;
      } else matched = periodSlots;
    }

    const open = views.filter((v) => v.availability === 'open');
    const relevant = matched.length ? matched : views;
    const firstStart = relevant.length
      ? relevant[0].slot.start.getTime()
      : (c.start?.getTime() ?? Number.MAX_SAFE_INTEGER);
    hits.push({
      kind: 'event',
      candidate: c,
      slots: views,
      matched,
      distanceKm: distanceOf(center, [
        ...(matched.length ? matched.map((v) => v.place) : [c.place]),
      ]),
      dateKey: Math.min(
        firstStart,
        Math.max(c.start?.getTime() ?? firstStart, now.getTime()),
      ),
      relevance: slotCriteria
        ? Math.max(...matched.map((v) => textScore(c, tokens, v.task)))
        : textScore(c, tokens, 'any'),
      urgency: maxUrgency(
        (matched.length ? matched : views).map((v) => v.urgency),
      ),
      freeSeats: open.reduce((s, v) => s + v.slot.free, 0),
    });
  }
  return { hits, unlocated };
}

export type SortKey = NonNullable<Criteria['sort']>;

/** Tri total et stable (identifiant en dernier recours) : pagination sans doublon ni trou. */
export function sortHits<H extends Hit>(hits: H[], sort: SortKey): H[] {
  const id = (h: Hit) =>
    h.kind === 'event' ? h.candidate.id * 1e7 : h.view.slot.id;
  const date = (a: Hit, b: Hit) => a.dateKey - b.dateKey;
  const cmp: Record<SortKey, (a: Hit, b: Hit) => number> = {
    relevance: (a, b) => b.relevance - a.relevance || date(a, b),
    distance: (a, b) =>
      (a.distanceKm ?? Number.MAX_VALUE) - (b.distanceKm ?? Number.MAX_VALUE) ||
      date(a, b),
    date,
    newest: (a, b) =>
      (b.candidate.publishedAt?.getTime() ?? 0) -
        (a.candidate.publishedAt?.getTime() ?? 0) || date(a, b),
    seats: (a, b) => b.freeSeats - a.freeSeats || date(a, b),
    urgency: (a, b) =>
      urgencyRank(b.urgency) - urgencyRank(a.urgency) || date(a, b),
    compatibility: (a, b) => (b.score ?? 0) - (a.score ?? 0) || date(a, b),
  };
  return [...hits].sort((a, b) => cmp[sort](a, b) || id(a) - id(b));
}

export function defaultSort(criteria: Criteria): SortKey {
  if (criteria.sort) return criteria.sort;
  return criteria.tokens.length ? 'relevance' : 'date';
}

/** Clé de résultat (déduplication des alertes) : événement `e:<id>` ou créneau `s:<id>`. */
export const resultKey = (h: Hit) =>
  h.kind === 'event' ? `e:${h.candidate.id}` : `s:${h.view.slot.id}`;
