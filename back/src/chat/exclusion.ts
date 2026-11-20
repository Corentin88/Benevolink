import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

/** Exclusion événementielle en vigueur (lot 7h). */
export async function isExcluded(db: Db, eventId: number, userId: number) {
  const row = await db.event_exclusion.findFirst({
    where: { event_id: eventId, active_user_id: userId },
    select: { id: true },
  });
  return !!row;
}

/** Nouvelle candidature ou affectation refusée tant que l'exclusion est effective. */
export async function assertNotExcluded(
  db: Db,
  eventId: number,
  userId: number,
) {
  if (await isExcluded(db, eventId, userId))
    throw new ForbiddenException({
      statusCode: 403,
      message:
        'Vous avez été exclu de cet événement par son organisateur : nouvelle candidature impossible. Vous pouvez contester cette décision depuis « Modération et signalements ».',
      code: 'EVENT_EXCLUDED',
    });
}
