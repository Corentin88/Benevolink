import type {
  achievement_kind,
  badge_beneficiary,
  badge_criterion,
  badge_family,
  badge_tier,
} from 'prisma/generated/prisma/enums';
import {
  KarmaFact,
  validatedByOther,
  volunteerTargets,
} from 'src/karma/karma-rules';

/**
 * Règles des badges (lot 6b). Aucune XP, aucune durée, aucun classement : un badge récompense
 * des réalisations validées (faits du lot 4, mêmes règles que le karma 6a), jamais une
 * candidature ou une inscription. Les badges ne dépendent PAS des points de karma appliqués
 * (une participation au plafond compte) et une pénalité de karma ne retire aucun badge.
 */

export const TIERS: { tier: badge_tier; label: string }[] = [
  { tier: 'bronze', label: 'Bronze' },
  { tier: 'silver', label: 'Argent' },
  { tier: 'gold', label: 'Or' },
];

/** Paliers : catégories et domaines (bénévole, association) / mobilisation (association) */
export const TIERED_THRESHOLDS = [3, 10, 25] as const;
export const MOBILIZATION_THRESHOLDS = [10, 50, 100] as const;

export interface BadgeSeed {
  code: string;
  beneficiary: badge_beneficiary;
  family: badge_family;
  criterion: badge_criterion;
  ref_key: string;
  threshold: number;
  tier: badge_tier | null;
  name: string;
  description: string;
  icon: string;
}

const general = (
  beneficiary: badge_beneficiary,
  family: badge_family,
  criterion: badge_criterion,
  list: [string, number, string, string, string][],
): BadgeSeed[] =>
  list.map(([code, threshold, name, description, icon]) => ({
    code,
    beneficiary,
    family,
    criterion,
    ref_key: '',
    threshold,
    tier: null,
    name,
    description,
    icon,
  }));

/** Badges généraux : identifiants stables (`code`), jamais réutilisés. */
export const GENERAL_BADGES: BadgeSeed[] = [
  ...general('volunteer', 'volunteer_general', 'events', [
    [
      'volunteer.events.1',
      1,
      'Premier pas',
      'Première participation validée à un événement.',
      'footprints',
    ],
    [
      'volunteer.events.5',
      5,
      'Bénévole actif',
      'Participation validée à 5 événements.',
      'sprout',
    ],
    [
      'volunteer.events.10',
      10,
      'Bénévole engagé',
      'Participation validée à 10 événements.',
      'heart-handshake',
    ],
    [
      'volunteer.events.25',
      25,
      'Solidaire confirmé',
      'Participation validée à 25 événements.',
      'hand-heart',
    ],
    [
      'volunteer.events.50',
      50,
      'Pilier solidaire',
      'Participation validée à 50 événements.',
      'landmark',
    ],
    [
      'volunteer.events.100',
      100,
      'Centurion',
      'Participation validée à 100 événements.',
      'crown',
    ],
  ]),
  ...general('volunteer', 'volunteer_general', 'late_replacements', [
    [
      'volunteer.replacements.1',
      1,
      'À la rescousse',
      'Un remplacement de dernière minute effectué.',
      'life-buoy',
    ],
    [
      'volunteer.replacements.10',
      10,
      'Super remplaçant',
      '10 remplacements de dernière minute effectués.',
      'zap',
    ],
  ]),
  ...general('volunteer', 'volunteer_general', 'distinct_categories', [
    [
      'volunteer.categories.3',
      3,
      'Polyvalent',
      'Missions effectuées dans 3 catégories différentes.',
      'shapes',
    ],
  ]),
  ...general('volunteer', 'volunteer_general', 'distinct_domains', [
    [
      'volunteer.domains.5',
      5,
      'Explorateur',
      'Participation à des événements de 5 domaines différents.',
      'compass',
    ],
  ]),
  ...general('volunteer', 'volunteer_general', 'distinct_organizations', [
    [
      'volunteer.organizations.5',
      5,
      'Sans frontières',
      'Participation aux événements de 5 associations différentes.',
      'globe',
    ],
  ]),
  ...general('organization', 'organization_general', 'realized_events', [
    [
      'organization.events.1',
      1,
      'Premier événement',
      'Premier événement réalisé.',
      'flag',
    ],
    [
      'organization.events.5',
      5,
      'Association active',
      '5 événements réalisés.',
      'sprout',
    ],
    [
      'organization.events.10',
      10,
      'Association engagée',
      '10 événements réalisés.',
      'heart-handshake',
    ],
    [
      'organization.events.25',
      25,
      'Association confirmée',
      '25 événements réalisés.',
      'hand-heart',
    ],
    [
      'organization.events.50',
      50,
      'Pilier associatif',
      '50 événements réalisés.',
      'landmark',
    ],
    [
      'organization.events.100',
      100,
      'Centenaire',
      '100 événements réalisés.',
      'crown',
    ],
  ]),
  ...general('organization', 'organization_general', 'distinct_volunteers', [
    [
      'organization.volunteers.25',
      25,
      'Mobilisatrice',
      '25 bénévoles différents ont participé à ses événements.',
      'users',
    ],
    [
      'organization.volunteers.100',
      100,
      'Grande communauté',
      '100 bénévoles différents ont participé à ses événements.',
      'users-round',
    ],
  ]),
  ...TIERS.map(({ tier, label }, i) => ({
    code: `organization.mobilization.${tier}`,
    beneficiary: 'organization' as const,
    family: 'organization_mobilization' as const,
    criterion: 'distinct_volunteers' as const,
    ref_key: '',
    threshold: MOBILIZATION_THRESHOLDS[i],
    tier,
    name: `Mobilisation — ${label}`,
    description: `${MOBILIZATION_THRESHOLDS[i]} bénévoles différents mobilisés sur des événements réalisés.`,
    icon: `mobilization-${tier}`,
  })),
];

/** Badges à paliers d'une catégorie de mission ou d'un domaine (référentiel existant). */
export function tieredSeeds(
  family: 'volunteer_category' | 'volunteer_domain' | 'organization_domain',
  ref: string,
): BadgeSeed[] {
  const spec = {
    volunteer_category: {
      beneficiary: 'volunteer' as const,
      criterion: 'category_events' as const,
      prefix: 'volunteer.category',
      text: (n: number) =>
        `Participation à ${n} événements sur des missions de la catégorie « ${ref} ».`,
    },
    volunteer_domain: {
      beneficiary: 'volunteer' as const,
      criterion: 'domain_events' as const,
      prefix: 'volunteer.domain',
      text: (n: number) =>
        `Participation à ${n} événements du domaine « ${ref} ».`,
    },
    organization_domain: {
      beneficiary: 'organization' as const,
      criterion: 'domain_realized_events' as const,
      prefix: 'organization.domain',
      text: (n: number) => `${n} événements réalisés du domaine « ${ref} ».`,
    },
  }[family];
  return TIERS.map(({ tier, label }, i) => ({
    code: `${spec.prefix}:${ref}:${tier}`,
    beneficiary: spec.beneficiary,
    family,
    criterion: spec.criterion,
    ref_key: ref,
    threshold: TIERED_THRESHOLDS[i],
    tier,
    name: `${ref} — ${label}`,
    description: spec.text(TIERED_THRESHOLDS[i]),
    icon: `${family.endsWith('category') ? 'category' : 'domain'}-${tier}`,
  }));
}

/** Catalogue attendu pour le référentiel courant (catégories, domaines). */
export function catalogSeeds(categories: string[], domains: string[]) {
  return [
    ...GENERAL_BADGES,
    ...categories.flatMap((c) => tieredSeeds('volunteer_category', c)),
    ...domains.flatMap((d) => tieredSeeds('volunteer_domain', d)),
    ...domains.flatMap((d) => tieredSeeds('organization_domain', d)),
  ];
}

// -------------------------------------------------------------------------------------------------
// Faits de progression
// -------------------------------------------------------------------------------------------------

export interface FactKey {
  kind: achievement_kind;
  ref: string;
}

export const factKey = (f: FactKey) => `${f.kind}|${f.ref}`;

/** Classification d'un événement : domaines, catégories de chaque tâche. */
export interface Classification {
  domains: string[];
  taskCategories: Record<string, string[]>;
}

export interface VolunteerFact extends KarmaFact {
  task_id: number;
}

/**
 * Réalisations d'un bénévole pour UN événement (« achievementFacts » du lot 6a, rendu
 * transactionnel et par événement), mêmes règles que le karma (`volunteerTargets`) :
 *  - participation : au moins une participation confirmée validée par un autre que le
 *    bénévole, une seule par événement quel que soit le nombre de tâches, créneaux ou heures ;
 *  - remplacement tardif : bonus confirmé ET participation retenue ;
 *  - catégories : celles des tâches réellement effectuées (participation validée sur un de
 *    leurs créneaux), une fois par événement et catégorie ;
 *  - domaines et association organisatrice de l'événement.
 * Aucune participation retenue : aucun fait (une correction de présence les désactive tous).
 */
export function volunteerEventFacts(
  eventId: number,
  organizationId: number | null,
  facts: VolunteerFact[],
  classification: Classification,
): FactKey[] {
  const targets = volunteerTargets(eventId, facts);
  if (!targets.some((t) => t.origin === 'participation')) return [];
  const out: FactKey[] = [{ kind: 'participation', ref: '' }];
  if (targets.some((t) => t.origin === 'late_replacement'))
    out.push({ kind: 'late_replacement', ref: '' });
  if (organizationId !== null)
    out.push({ kind: 'organization', ref: String(organizationId) });
  for (const d of new Set(classification.domains))
    out.push({ kind: 'domain', ref: d });
  const tasks = new Set(
    facts
      .filter(
        (f) =>
          f.kind === 'participation' &&
          f.status === 'confirmed' &&
          validatedByOther(f),
      )
      .map((f) => f.task_id),
  );
  const categories = new Set(
    [...tasks].flatMap((t) => classification.taskCategories[String(t)] ?? []),
  );
  for (const c of categories) out.push({ kind: 'category', ref: c });
  return out;
}

/**
 * Faits d'une association pour un événement : rien tant qu'il n'est pas RÉALISÉ (clôturé `end`
 * avec au moins une participation validée par un autre que le participant, règle du karma
 * associatif). Brouillon, publié, en cours ou annulé : aucun fait.
 */
export function organizationEventFacts(
  realized: boolean,
  classification: Classification,
  volunteerIds: number[],
): FactKey[] {
  if (!realized) return [];
  return [
    { kind: 'realized_event', ref: '' },
    ...[...new Set(classification.domains)].map((d) => ({
      kind: 'realized_domain' as const,
      ref: d,
    })),
    ...[...new Set(volunteerIds)].map((id) => ({
      kind: 'volunteer' as const,
      ref: String(id),
    })),
  ];
}

// -------------------------------------------------------------------------------------------------
// Compteurs et évaluation
// -------------------------------------------------------------------------------------------------

/** Faits actifs regroupés : nature → référence → nombre d'événements */
export type FactCounts = Map<achievement_kind, Map<string, number>>;

export function toCounts(
  rows: { kind: achievement_kind; ref: string; count: number }[],
): FactCounts {
  const counts: FactCounts = new Map();
  for (const r of rows) {
    const m = counts.get(r.kind) ?? new Map<string, number>();
    m.set(r.ref, (m.get(r.ref) ?? 0) + r.count);
    counts.set(r.kind, m);
  }
  return counts;
}

const total = (m?: Map<string, number>) =>
  [...(m?.values() ?? [])].reduce((a, b) => a + b, 0);
const distinct = (m?: Map<string, number>) =>
  [...(m?.values() ?? [])].filter((n) => n > 0).length;

/** Valeur d'un critère (ensemble fermé, interprété ici uniquement). */
export function criterionValue(
  criterion: badge_criterion,
  ref: string,
  c: FactCounts,
): number {
  switch (criterion) {
    case 'events':
      return total(c.get('participation'));
    case 'late_replacements':
      return total(c.get('late_replacement'));
    case 'distinct_categories':
      return distinct(c.get('category'));
    case 'distinct_domains':
      return distinct(c.get('domain'));
    case 'distinct_organizations':
      return distinct(c.get('organization'));
    case 'category_events':
      return c.get('category')?.get(ref) ?? 0;
    case 'domain_events':
      return c.get('domain')?.get(ref) ?? 0;
    case 'realized_events':
      return total(c.get('realized_event'));
    case 'domain_realized_events':
      return c.get('realized_domain')?.get(ref) ?? 0;
    case 'distinct_volunteers':
      return distinct(c.get('volunteer'));
  }
}

export interface DefinitionRow {
  id: number;
  criterion: badge_criterion;
  ref_key: string;
  threshold: number;
  status: 'active' | 'archived';
}

export interface AwardRow {
  definition_id: number;
  active: boolean;
}

export type AwardChange =
  | { action: 'grant'; definitionId: number; count: number; isNew: boolean }
  | { action: 'revoke'; definitionId: number; count: number };

/**
 * Attributions à écrire pour aligner les badges sur les compteurs (idempotent). Retrait seulement
 * si le compteur repasse sous le seuil (correction de présence) : une pénalité de karma n'agit
 * jamais ici. Badge archivé : plus aucune NOUVELLE attribution ; un acquis légitime reste acquis,
 * mais une correction qui invalide les faits le retire (l'archivage ne protège pas une erreur).
 */
export function planAwards(
  definitions: DefinitionRow[],
  awards: AwardRow[],
  counts: FactCounts,
): AwardChange[] {
  const byDef = new Map(awards.map((a) => [a.definition_id, a]));
  const changes: AwardChange[] = [];
  for (const d of definitions) {
    const count = criterionValue(d.criterion, d.ref_key, counts);
    const met = count >= d.threshold;
    const award = byDef.get(d.id);
    if (met && !award?.active && d.status === 'active')
      changes.push({
        action: 'grant',
        definitionId: d.id,
        count,
        isNew: !award,
      });
    else if (!met && award?.active)
      changes.push({ action: 'revoke', definitionId: d.id, count });
  }
  return changes;
}

// ---------------------------------------------------------------------------------------------
// Administration du catalogue (lot 6d.4) : ensembles FERMÉS, aucune expression configurable
// ---------------------------------------------------------------------------------------------

/**
 * Combinaisons autorisées famille → bénéficiaire, critères, référence. `ref` : catégorie de
 * mission (`skill_category.name`), domaine (`domain.name`) ou aucune ('').
 */
export const FAMILY_RULES: Record<
  badge_family,
  {
    beneficiary: badge_beneficiary;
    criteria: badge_criterion[];
    ref: 'category' | 'domain' | null;
  }
> = {
  volunteer_general: {
    beneficiary: 'volunteer',
    criteria: [
      'events',
      'late_replacements',
      'distinct_categories',
      'distinct_domains',
      'distinct_organizations',
    ],
    ref: null,
  },
  volunteer_category: {
    beneficiary: 'volunteer',
    criteria: ['category_events'],
    ref: 'category',
  },
  volunteer_domain: {
    beneficiary: 'volunteer',
    criteria: ['domain_events'],
    ref: 'domain',
  },
  organization_general: {
    beneficiary: 'organization',
    criteria: ['realized_events', 'distinct_volunteers'],
    ref: null,
  },
  organization_domain: {
    beneficiary: 'organization',
    criteria: ['domain_realized_events'],
    ref: 'domain',
  },
  organization_mobilization: {
    beneficiary: 'organization',
    criteria: ['distinct_volunteers'],
    ref: null,
  },
};

/** Icônes autorisées : celles du catalogue livré (noms lucide), paliers compris. */
export const BADGE_ICONS: string[] = [
  ...new Set([
    'award',
    ...catalogSeeds([], []).map((s) => s.icon),
    ...TIERS.flatMap(({ tier }) => [
      `category-${tier}`,
      `domain-${tier}`,
      `mobilization-${tier}`,
    ]),
  ]),
].sort();

/** Code stable d'une définition créée par l'administration (unique comme ses conditions). */
export const adminBadgeCode = (d: {
  family: string;
  criterion: string;
  ref_key: string;
  threshold: number;
}) =>
  `custom.${d.family}.${d.criterion}${d.ref_key ? `:${d.ref_key}` : ''}.${d.threshold}`;
