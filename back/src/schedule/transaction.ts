import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';

/**
 * Transaction en READ COMMITTED pour les reports et reconfirmations : chaque lecture faite après
 * un verrou (SELECT … FOR UPDATE) voit le dernier état validé, et non un instantané pris avant
 * l'attente du verrou (REPEATABLE READ). Les invariants reposent sur les verrous de ligne.
 */
export function readCommitted<T>(
  prisma: PrismaService,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(fn, { isolationLevel: 'ReadCommitted' });
}
