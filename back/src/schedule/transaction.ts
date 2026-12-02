import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';
import { TX_DEFAULTS } from 'prisma/transaction-defaults';

export { BACKGROUND_TX } from 'prisma/transaction-defaults';

/** Délais d'une transaction interactive (le niveau d'isolation reste READ COMMITTED). */
export interface TxTimings {
  maxWait?: number;
  timeout?: number;
}

/**
 * Transaction en READ COMMITTED : chaque lecture faite après un verrou (SELECT … FOR UPDATE)
 * voit le dernier état validé, et non un instantané pris avant l'attente du verrou
 * (REPEATABLE READ). Les invariants reposent sur les verrous de ligne. Délais par défaut :
 * `TX_DEFAULTS` ; `BACKGROUND_TX` pour les files traitées en arrière-plan.
 */
export function readCommitted<T>(
  prisma: Pick<PrismaService, '$transaction'>,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  timings: TxTimings = {},
): Promise<T> {
  return prisma.$transaction(fn, {
    isolationLevel: TX_DEFAULTS.isolationLevel,
    maxWait: timings.maxWait ?? TX_DEFAULTS.maxWait,
    timeout: timings.timeout ?? TX_DEFAULTS.timeout,
  });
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
