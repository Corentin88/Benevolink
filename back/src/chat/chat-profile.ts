import type { Prisma } from 'prisma/generated/prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import {
  DEFINITION_SELECT,
  categoryLabels,
  presentDefinition,
} from 'src/badge/badge-presentation';
import { KARMA_SCALE } from 'src/karma/karma-rules';

type Db = Prisma.TransactionClient | PrismaService;

/** Badges affichés dans le chat (règle 4) : trois au plus. */
export const FEATURED_MAX = 3;

export interface FeaturedBadge {
  code: string;
  name: string;
  refLabel: string | null;
  icon: string;
  tier: string | null;
  family: string;
}

/** Codes choisis (JSON stocké), bornés et dédoublonnés ; NULL = sélection automatique. */
export function parseFeatured(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  return [
    ...new Set(raw.filter((c): c is string => typeof c === 'string')),
  ].slice(0, FEATURED_MAX);
}

/**
 * Sélection : badges choisis ENCORE acquis (un badge retiré n'est jamais affiché), sinon
 * sélection automatique = plus hauts seuils, puis plus récents. Pure.
 */
export function pickFeatured<T extends { code: string; threshold: number }>(
  earned: T[],
  chosen: string[] | null,
): T[] {
  if (chosen) {
    const byCode = new Map(earned.map((b) => [b.code, b]));
    return chosen
      .map((c) => byCode.get(c))
      .filter((b): b is T => !!b)
      .slice(0, FEATURED_MAX);
  }
  // `earned` est déjà trié par obtention décroissante : tri stable sur le seuil
  return [...earned]
    .sort((a, b) => b.threshold - a.threshold)
    .slice(0, FEATURED_MAX);
}

/**
 * Repères publics des participants d'un salon, en requêtes groupées : karma actuel (nombre seul),
 * événements réalisés (faits de participation), badges mis en avant. Jamais l'historique du karma,
 * les notes individuelles ni la progression.
 */
export async function chatProfiles(db: Db, userIds: number[]) {
  const ids = [...new Set(userIds)];
  const result = new Map<
    number,
    { karma: number; realizedEvents: number; badges: FeaturedBadge[] }
  >();
  if (ids.length === 0) return result;
  const [karma, facts, awards, prefs, labels] = await Promise.all([
    db.karma_account.findMany({
      where: { user_id: { in: ids } },
      select: { user_id: true, balance: true },
    }),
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
      where: { owner_type: 'volunteer', owner_id: { in: ids }, active: true },
      orderBy: { awarded_at: 'desc' },
      select: { owner_id: true, definition: { select: DEFINITION_SELECT } },
    }),
    db.chat_preference.findMany({
      where: { user_id: { in: ids } },
      select: { user_id: true, featured_badges: true },
    }),
    categoryLabels(db),
  ]);
  const balance = new Map(karma.map((k) => [k.user_id!, k.balance]));
  const events = new Map(facts.map((f) => [f.owner_id, f._count._all]));
  const chosen = new Map(
    prefs.map((p) => [p.user_id, parseFeatured(p.featured_badges)]),
  );
  const earnedBy = new Map<number, ReturnType<typeof presentDefinition>[]>();
  for (const a of awards) {
    const list = earnedBy.get(a.owner_id) ?? [];
    list.push(presentDefinition(a.definition, labels));
    earnedBy.set(a.owner_id, list);
  }
  for (const id of ids)
    result.set(id, {
      karma: balance.get(id) ?? KARMA_SCALE.initial,
      realizedEvents: events.get(id) ?? 0,
      badges: pickFeatured(earnedBy.get(id) ?? [], chosen.get(id) ?? null).map(
        (b) => ({
          code: b.code,
          name: b.name,
          refLabel: b.refLabel,
          icon: b.icon,
          tier: b.tier,
          family: b.family,
        }),
      ),
    });
  return result;
}
