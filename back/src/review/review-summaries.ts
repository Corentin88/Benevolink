import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';
import type { review_direction } from 'prisma/generated/prisma/enums';
import { ReputationRow, summarize } from './review-rules';

type Db = Prisma.TransactionClient | PrismaService;

/**
 * Agrégats de réputation en une requête groupée (aucune requête par ligne) : avis publiés
 * seulement (en attente, masqués et invalidés exclus par leur statut).
 */
export async function reviewSummaries(
  db: Db,
  direction: review_direction,
  ownerIds: number[],
) {
  const field =
    direction === 'volunteer_review' ? 'volunteer_id' : 'organization_id';
  const ids = [...new Set(ownerIds)];
  const groups = ids.length
    ? await db.review.groupBy({
        by: [field],
        where: { direction, status: 'published', [field]: { in: ids } },
        _count: { _all: true },
        _avg: { criterion_1: true, criterion_2: true, criterion_3: true },
      })
    : [];
  const rows = new Map<number, ReputationRow>();
  for (const g of groups) {
    const owner = (g as Record<string, unknown>)[field] as number;
    rows.set(owner, {
      count: g._count._all,
      avg1: g._avg.criterion_1,
      avg2: g._avg.criterion_2,
      avg3: g._avg.criterion_3,
    });
  }
  return new Map(ids.map((id) => [id, summarize(direction, rows.get(id))]));
}
