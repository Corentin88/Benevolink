import type { notification_kind } from 'prisma/generated/prisma/enums';
import {
  assignment_status,
  saved_search_alert,
  task_slot_status,
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import type { PrismaService } from 'prisma/prisma.service';
import { DISCOVERABLE } from './candidate-loader.service';

/** Notifications du lot 8 revérifiées par l'outbox juste avant l'envoi de l'e-mail. */
export const DISCOVERY_OUTBOX_KINDS: ReadonlySet<notification_kind> = new Set([
  'followed_organization_event',
  'favorite_seat_available',
  'favorite_event_changed',
  'favorite_event_cancelled',
  'favorite_reminder',
  'saved_search_alert',
] as notification_kind[]);

/** Identifiants des recherches regroupées dans une alerte (`saved-search:<id-id-…>:<minute>`). */
export function savedSearchIds(dedupeKey: string): number[] {
  const m = /^saved-search:([\d-]+):\d+$/.exec(dedupeKey);
  return m
    ? m[1]
        .split('-')
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0)
    : [];
}

/**
 * Lot 8 — revérification au moment de l'envoi (comme les e-mails du chat, lot 7f) : préférences
 * générales déjà relues par `wantsEmail` ; ici, état propre à chaque type. Renvoie le code
 * d'abandon (`PREFERENCE_OFF`, `OBSOLETE`) ou null pour envoyer.
 * - alerte de recherche : au moins une recherche concernée existe encore, alerte active ET option
 *   e-mail cochée ;
 * - suivi : toujours abonné, événement encore découvrable ;
 * - favori : toujours en favori ; place libérée : créneau encore ouvert, futur, avec une place
 *   libre, et le compte n'y est pas déjà engagé ; rappel : événement pas encore commencé.
 */
export async function discoveryEmailSkip(
  prisma: PrismaService,
  n: {
    user_id: number;
    kind: notification_kind;
    resource_type: string;
    resource_id: number;
    dedupe_key: string;
  },
  now = new Date(),
): Promise<string | null> {
  switch (n.kind) {
    case 'saved_search_alert': {
      const ids = savedSearchIds(n.dedupe_key);
      const wanted = await prisma.saved_search.count({
        where: {
          id: { in: ids.length ? ids : [n.resource_id] },
          user_id: n.user_id,
          alert: { not: saved_search_alert.off },
          alert_email: true,
        },
      });
      return wanted > 0 ? null : 'PREFERENCE_OFF';
    }
    case 'followed_organization_event': {
      const event = await prisma.event.findFirst({
        where: { id: n.resource_id, ...DISCOVERABLE },
        select: { organization_id: true },
      });
      if (!event?.organization_id) return 'OBSOLETE';
      const follows = await prisma.organization_follow.count({
        where: { user_id: n.user_id, organization_id: event.organization_id },
      });
      return follows ? null : 'PREFERENCE_OFF';
    }
    case 'favorite_event_changed':
    case 'favorite_event_cancelled':
    case 'favorite_reminder': {
      const favorite = await prisma.favorite_event.findUnique({
        where: {
          user_id_event_id: { user_id: n.user_id, event_id: n.resource_id },
        },
        select: { event: { select: { start: true } } },
      });
      if (!favorite) return 'PREFERENCE_OFF';
      if (n.kind === 'favorite_reminder') {
        const visible = await prisma.event.count({
          where: { id: n.resource_id, ...DISCOVERABLE, start: { gt: now } },
        });
        return visible ? null : 'OBSOLETE';
      }
      return null;
    }
    case 'favorite_seat_available': {
      const favorite = await prisma.favorite_slot.count({
        where: { user_id: n.user_id, slot_id: n.resource_id },
      });
      if (!favorite) return 'PREFERENCE_OFF';
      const slot = await prisma.task_slot.findFirst({
        where: {
          id: n.resource_id,
          status: task_slot_status.open,
          start: { gt: now },
          task: { event: DISCOVERABLE },
        },
        select: { capacity: true },
      });
      if (!slot) return 'OBSOLETE';
      const [held, offered, engaged] = await Promise.all([
        prisma.task_assign.count({
          where: {
            slot_id: n.resource_id,
            status: { not: assignment_status.cancelled },
          },
        }),
        prisma.waitlist_offer.count({
          where: {
            slot_id: n.resource_id,
            status: waitlist_offer_status.pending,
          },
        }),
        prisma.user_apply_task.count({
          where: {
            slot_id: n.resource_id,
            user_id: n.user_id,
            state: {
              in: [
                user_apply_task_state.in_progress,
                user_apply_task_state.waitlisted,
                user_apply_task_state.accept,
              ],
            },
          },
        }),
      ]);
      if (engaged) return 'OBSOLETE';
      return slot.capacity - held - offered > 0 ? null : 'OBSOLETE';
    }
    default:
      return null;
  }
}
