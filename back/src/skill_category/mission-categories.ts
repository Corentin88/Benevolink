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
  db: Pick<Prisma.TransactionClient, 'skill_category'>,
): Promise<string[]> {
  const existing = await db.skill_category.findMany({ select: { name: true } });
  const known = new Set(existing.map((c) => normalizeCategory(c.name)));
  const missing = MISSION_CATEGORIES.filter(
    (name) => !known.has(normalizeCategory(name)),
  );
  if (missing.length)
    await db.skill_category.createMany({
      data: missing.map((name) => ({ name })),
      skipDuplicates: true,
    });
  return missing;
}
