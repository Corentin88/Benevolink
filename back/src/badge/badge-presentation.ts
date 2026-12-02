import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';
import { criterionValue, FactCounts } from './badge-rules';

type Tx = Prisma.TransactionClient;

export const DEFINITION_SELECT = {
  id: true,
  code: true,
  name: true,
  description: true,
  icon: true,
  family: true,
  criterion: true,
  ref_key: true,
  threshold: true,
  tier: true,
  status: true,
} as const;
export type Definition = Prisma.badge_definitionGetPayload<{
  select: typeof DEFINITION_SELECT;
}>;

/** Libellés d'affichage des catégories de mission (6d.4) : identifiant → libellé corrigé. */
export type CategoryLabels = Map<string, string>;

export async function categoryLabels(
  db: Pick<Prisma.TransactionClient, 'skill_category'>,
): Promise<CategoryLabels> {
  const rows = await db.skill_category.findMany({
    where: { label: { not: null } },
    select: { name: true, label: true },
  });
  return new Map(rows.map((r) => [r.name, r.label!]));
}

const isCategoryFamily = (family: string) => family.endsWith('_category');

/**
 * Libellé de la référence (catégorie : libellé d'affichage, sinon identifiant ; domaine : nom)
 * et nom affiché : un nom généré « <identifiant> — <palier> » suit le libellé corrigé ; un nom
 * modifié par un administrateur est conservé tel quel. Aucune donnée réécrite.
 */
export function displayRef(
  d: { family: string; ref_key: string; name: string },
  labels?: CategoryLabels,
) {
  const label =
    d.ref_key && isCategoryFamily(d.family)
      ? labels?.get(d.ref_key)
      : undefined;
  const generated = `${d.ref_key} — `;
  return {
    refLabel: d.ref_key ? (label ?? d.ref_key) : null,
    name:
      label && d.name.startsWith(generated)
        ? `${label} — ${d.name.slice(generated.length)}`
        : d.name,
  };
}

export const presentDefinition = (d: Definition, labels?: CategoryLabels) => ({
  code: d.code,
  ...displayRef(d, labels),
  description: d.description,
  icon: d.icon,
  family: d.family,
  criterion: d.criterion,
  refKey: d.ref_key || null,
  threshold: d.threshold,
  tier: d.tier,
});

/** Repère compact d'un badge (liste de candidats) : jamais de date ni de progression. */
export interface BadgeHighlight {
  code: string;
  name: string;
  refLabel: string | null;
  icon: string;
  family: string;
  refKey: string | null;
  threshold: number;
  tier: string | null;
}

/**
 * Lot 6d.3 — repères de réputation d'une liste de bénévoles, en DEUX requêtes groupées (jamais
 * une par candidat) : nombre d'événements à participation validée (faits `participation`,
 * mêmes règles que les badges) et badges obtenus utiles au tri visuel de l'équipe : meilleur
 * badge de participation et badges des catégories de mission demandées (`ref_key` = identifiant
 * stable de la catégorie). Aucune progression, aucune date.
 */
export async function volunteerHighlights(
  db: PrismaService | Tx,
  volunteerIds: number[],
  categories: string[],
) {
  const ids = [...new Set(volunteerIds)];
  const refs = [...new Set(categories)];
  const labels = await categoryLabels(db);
  const [facts, awards] = ids.length
    ? await Promise.all([
        db.achievement_fact.groupBy({
          by: ['owner_id'],
          where: {
            owner_type: 'volunteer',
            owner_id: { in: ids },
            kind: 'participation',
            active: true,
          },
          _count: { _all: true },
        }),
        db.badge_award.findMany({
          where: {
            owner_type: 'volunteer',
            owner_id: { in: ids },
            active: true,
            definition: {
              OR: [
                { family: 'volunteer_general', criterion: 'events' },
                ...(refs.length
                  ? [
                      {
                        family: 'volunteer_category' as const,
                        ref_key: { in: refs },
                      },
                    ]
                  : []),
              ],
            },
          },
          select: { owner_id: true, definition: { select: DEFINITION_SELECT } },
        }),
      ])
    : [[], []];
  const events = new Map(facts.map((f) => [f.owner_id, f._count._all]));
  // Meilleur palier par piste (participation ; chaque catégorie)
  const best = new Map<number, Map<string, Definition>>();
  for (const a of awards) {
    const tracks = best.get(a.owner_id) ?? new Map<string, Definition>();
    const key = `${a.definition.family}|${a.definition.ref_key}`;
    const current = tracks.get(key);
    if (!current || current.threshold < a.definition.threshold)
      tracks.set(key, a.definition);
    best.set(a.owner_id, tracks);
  }
  return new Map(
    ids.map((id) => [
      id,
      {
        realizedEvents: events.get(id) ?? 0,
        badges: [...(best.get(id)?.values() ?? [])].map(
          (d): BadgeHighlight => ({
            code: d.code,
            ...displayRef(d, labels),
            icon: d.icon,
            family: d.family,
            refKey: d.ref_key || null,
            threshold: d.threshold,
            tier: d.tier,
          }),
        ),
      },
    ]),
  );
}

/**
 * Repères d'un candidat pour UNE mission : meilleur badge de participation et badges des
 * catégories de cette mission seulement. Nouveau bénévole = 0 et aucun badge (jamais bloquant).
 */
export function relevantExperience(
  highlight: { realizedEvents: number; badges: BadgeHighlight[] } | undefined,
  categories: string[],
) {
  return {
    realizedEvents: highlight?.realizedEvents ?? 0,
    badges: (highlight?.badges ?? []).filter(
      (b) =>
        b.family === 'volunteer_general' ||
        (b.refKey !== null && categories.includes(b.refKey)),
    ),
  };
}

/** Pistes de progression (exportée pour les tests). */
export function tracks(
  definitions: Definition[],
  earnedIds: Set<number>,
  counts: FactCounts,
  labels?: CategoryLabels,
) {
  const groups = new Map<string, Definition[]>();
  for (const d of definitions) {
    const key = `${d.family}|${d.criterion}|${d.ref_key}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort((a, b) => a.threshold - b.threshold);
    const head = sorted[0];
    const current = criterionValue(head.criterion, head.ref_key, counts);
    const best = [...sorted].reverse().find((d) => earnedIds.has(d.id)) ?? null;
    const next =
      sorted.find((d) => !earnedIds.has(d.id) && d.threshold > current) ??
      sorted.find((d) => !earnedIds.has(d.id)) ??
      null;
    return {
      family: head.family,
      criterion: head.criterion,
      refKey: head.ref_key || null,
      refLabel: displayRef(head, labels).refLabel,
      current,
      best: best ? presentDefinition(best, labels) : null,
      next: next
        ? {
            ...presentDefinition(next, labels),
            remaining: Math.max(next.threshold - current, 0),
          }
        : null,
    };
  });
}
