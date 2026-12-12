import { BadRequestException } from '@nestjs/common';
import type { Prisma } from 'prisma/generated/prisma/client';

/**
 * Catégorie de mission choisie (lot 6b) : catégorie existante et NON archivée du catalogue
 * (`skill_category.name`, identifiant stable). Une catégorie archivée reste lisible sur les
 * missions qui l'avaient déjà, mais ne peut plus être choisie.
 */
export async function resolveCategory(
  db: Pick<Prisma.TransactionClient, 'skill_category'>,
  name: string,
): Promise<string> {
  const category = await db.skill_category.findUnique({
    where: { name: name.trim() },
    select: { name: true, archived_at: true },
  });
  if (!category || category.archived_at)
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: `Catégorie de mission inconnue ou archivée : ${name.trim()}`,
      code: 'CATEGORY_UNAVAILABLE',
    });
  return category.name;
}

/** Catégories exposées : la catégorie principale (une seule) et la liste complète (historique). */
export function presentCategories(rows: { name: string }[]) {
  const categories = [...new Set(rows.map((r) => r.name))].sort();
  return {
    category: categories.length === 1 ? categories[0] : null,
    categories,
  };
}
