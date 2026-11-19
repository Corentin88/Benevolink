import { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';

/**
 * Fin effective d'un événement (lot 7a) — définition commune au cycle de vie, à la clôture
 * manuelle et au chat : la plus tardive entre la fin publique prévue (`event.end`) et la fin du
 * dernier créneau non annulé (missions before, during et after comprises). Les dates publiques
 * de l'événement ne sont jamais modifiées.
 */
export function effectiveEventEnd(
  end: Date | null,
  lastSlotEnd: Date | null,
): Date | null {
  if (!end) return lastSlotEnd;
  if (!lastSlotEnd) return end;
  return lastSlotEnd.getTime() > end.getTime() ? lastSlotEnd : end;
}

/** Fin du dernier créneau non annulé de chaque événement (une requête groupée). */
export async function lastSlotEnds(
  db: Prisma.TransactionClient | PrismaService,
  eventIds: number[],
): Promise<Map<number, Date>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db.$queryRaw<{ event_id: number; last_end: Date }[]>`
    SELECT t.event_id AS event_id, MAX(s.end) AS last_end
    FROM task_slot s JOIN task t ON t.id = s.task_id
    WHERE t.event_id IN (${Prisma.join(eventIds)}) AND s.status <> 'cancelled'
    GROUP BY t.event_id`;
  return new Map(rows.map((r) => [Number(r.event_id), r.last_end]));
}
