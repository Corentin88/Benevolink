import { Prisma } from 'prisma/generated/prisma/client';
import { PrismaService } from 'prisma/prisma.service';

/**
 * Non-lus par salon (lot 7d) : messages d'autrui encore présents après la lecture enregistrée
 * côté serveur (multi-appareils). Ses propres messages ne comptent jamais. Une requête groupée.
 */
export async function unreadByRoom(
  db: PrismaService | Prisma.TransactionClient,
  userId: number,
  roomIds: number[],
): Promise<Map<number, number>> {
  const result = new Map<number, number>();
  if (roomIds.length === 0) return result;
  const rows = await db.$queryRaw<{ room_id: number; n: bigint }[]>`
    SELECT m.room_id, COUNT(*) AS n
    FROM chat_message m
    LEFT JOIN chat_member_state s ON s.room_id = m.room_id AND s.user_id = ${userId}
    WHERE m.room_id IN (${Prisma.join(roomIds)})
      AND m.id > COALESCE(s.last_read_message_id, 0)
      AND (m.author_id IS NULL OR m.author_id <> ${userId})
      AND m.deleted_at IS NULL AND m.removed_at IS NULL
    GROUP BY m.room_id`;
  for (const r of rows) result.set(Number(r.room_id), Number(r.n));
  return result;
}
