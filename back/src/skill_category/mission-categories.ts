import type { Prisma } from 'prisma/generated/prisma/client';

/**
 * Catégories de mission (lot 6b) : catalogue `skill_category`, identifiant stable = `name`.
 * Catégorie de mission ≠ domaine de l'événement ≠ compétences recherchées. « Autre » couvre
 * les activités non référencées. Les cinq catégories historiques (Autre, Nettoyage,
 * Restauration, Securité, Service) sont conservées telles quelles.
 */
export const MISSION_CATEGORIES = [
  'Accueil et information',
  'Logistique',
  'Montage et installation',
  'Communication',
  'Photographie et vidéo',
  'Animation',
  'Transport',
  'Administration',
  'Buvette',
  'Collecte et distribution',
] as const;

/** Clé anti-doublons : minuscules, sans accents ni ponctuation (« Sécurité » = « securite »). */
export const normalizeCategory = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Initialisation idempotente du catalogue : ajoute les catégories manquantes, jamais un doublon
 * d'un intitulé équivalent, ne modifie ni ne supprime aucune catégorie existante.
 */
export async function ensureMissionCategories(
  db: Pick<Prisma.TransactionClient, 'skill_category' | 'skill_category_key'>,
): Promise<string[]> {
  const existing = await db.skill_category.findMany({
    select: { name: true, label: true },
  });
  const known = new Set(
    existing.flatMap((c) =>
      [c.name, c.label].filter((t): t is string => !!t).map(normalizeCategory),
    ),
  );
  const missing = MISSION_CATEGORIES.filter(
    (name) => !known.has(normalizeCategory(name)),
  );
  if (missing.length) {
    await db.skill_category.createMany({
      data: missing.map((name) => ({ name })),
      skipDuplicates: true,
    });
    await db.skill_category_key.createMany({
      data: missing.map((name) => ({
        key: normalizeCategory(name),
        category_name: name,
        kind: 'name',
      })),
      skipDuplicates: true,
    });
  }
  return missing;
}

/**
 * Intitulés réservés d'une catégorie (6d.4) : identifiant, et libellé s'il en diffère une fois
 * normalisé. La clé primaire de `skill_category_key` garantit l'unicité côté MariaDB.
 */
export function categoryKeys(name: string, label: string | null) {
  const keys = [{ key: normalizeCategory(name), kind: 'name' }];
  if (label && normalizeCategory(label) !== keys[0].key)
    keys.push({ key: normalizeCategory(label), kind: 'label' });
  return keys;
}
