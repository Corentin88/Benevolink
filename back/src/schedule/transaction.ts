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

/**
 * Bonus de remplacement tardif (lot 4) : une affectation annulée avant la mission (créneau ou
 * événement annulé, reconfirmation refusée ou expirée) n'y ouvre jamais droit. Écarte les
 * événements `late_replacement` encore en attente des affectations annulées visées.
 */
export function dismissCancelledReplacementBonuses(
  tx: Prisma.TransactionClient,
  assignment: Prisma.task_assignWhereInput,
  now: Date,
  note: string,
) {
  return tx.karma_event.updateMany({
    where: {
      kind: 'late_replacement',
      status: 'pending',
      assignment: { ...assignment, status: 'cancelled' },
    },
    data: { status: 'dismissed', decided_at: now, note: note.slice(0, 500) },
  });
}
