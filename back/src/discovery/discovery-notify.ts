import type { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';
import { notify } from 'src/notification/notify';

type Tx = Prisma.TransactionClient;

/**
 * Notifications facultatives des favoris et associations suivies (6.8), écrites DANS la
 * transaction métier (publication, modification importante, annulation) via `notify()` :
 * déduplication, préférences (`followed_publication`, `favorite_change`) et outbox existantes.
 * Les comptes déjà engagés sur l'événement reçoivent déjà les notifications métier obligatoires :
 * ils sont exclus ici (pas de doublon). Textes sans identité de tiers.
 */
async function engagedUsers(tx: Tx, eventId: number): Promise<Set<number>> {
  const [assignments, applications] = await Promise.all([
    tx.task_assign.findMany({
      where: {
        task: { event_id: eventId },
        status: { not: assignment_status.cancelled },
      },
      select: { user_id: true },
    }),
    tx.user_apply_task.findMany({
      where: {
        task: { event_id: eventId },
        state: {
          in: [
            user_apply_task_state.in_progress,
            user_apply_task_state.waitlisted,
          ],
        },
      },
      select: { user_id: true },
    }),
  ]);
  return new Set([...assignments, ...applications].map((r) => r.user_id));
}

/** Publication d'un événement : abonnés de l'association (préférence `followedPublication`). */
export async function notifyFollowersOfPublication(
  tx: Tx,
  eventId: number,
  actorId?: number,
) {
  const event = await tx.event.findUnique({
    where: { id: eventId },
    select: {
      name: true,
      organization_id: true,
      organization: { select: { name: true } },
    },
  });
  if (!event?.organization_id) return 0;
  const followers = await tx.organization_follow.findMany({
    where: { organization_id: event.organization_id },
    select: { user_id: true },
  });
  if (!followers.length) return 0;
  return notify(
    tx,
    followers.map((f) => ({
      userId: f.user_id,
      kind: 'followed_organization_event' as const,
      title: `Nouvel événement de ${event.organization?.name ?? 'une association suivie'}`,
      body: `« ${event.name ?? 'Événement'} » vient d'être publié.`,
      link: `/event/${eventId}`,
      resourceType: 'event',
      resourceId: eventId,
      eventId,
      dedupeKey: `followed-publication:${eventId}`,
    })),
    actorId,
  );
}

/** Modification importante (dates, lieu) ou annulation : comptes ayant l'événement en favori. */
export async function notifyFavoritesOfEventChange(
  tx: Tx,
  eventId: number,
  change: 'changed' | 'cancelled',
  detail: string,
  actorId?: number,
  exclude: Set<number> = new Set(),
) {
  const [favorites, engaged, event] = await Promise.all([
    tx.favorite_event.findMany({
      where: { event_id: eventId },
      select: { user_id: true },
    }),
    engagedUsers(tx, eventId),
    tx.event.findUnique({ where: { id: eventId }, select: { name: true } }),
  ]);
  const targets = favorites
    .map((f) => f.user_id)
    .filter((u) => !engaged.has(u) && !exclude.has(u));
  if (!targets.length) return 0;
  const stamp = Math.floor(Date.now() / 60_000);
  return notify(
    tx,
    targets.map((userId) => ({
      userId,
      kind:
        change === 'cancelled'
          ? ('favorite_event_cancelled' as const)
          : ('favorite_event_changed' as const),
      title:
        change === 'cancelled'
          ? `Événement favori annulé : ${event?.name ?? ''}`
          : `Événement favori modifié : ${event?.name ?? ''}`,
      body: detail,
      link: `/event/${eventId}`,
      resourceType: 'event',
      resourceId: eventId,
      eventId,
      dedupeKey:
        change === 'cancelled'
          ? `favorite-cancelled:${eventId}`
          : `favorite-changed:${eventId}:${stamp}`,
    })),
    actorId,
  );
}
