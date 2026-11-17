import type { Prisma } from 'prisma/generated/prisma/client';
import type { notification_kind } from 'prisma/generated/prisma/enums';
import { formatPeriod } from 'src/mail/templates';

type Tx = Prisma.TransactionClient;

/**
 * Écriture des notifications internes (lot 5a). Appelée DANS la transaction de l'opération
 * métier : une action annulée (erreur, conflit, rollback) ne laisse aucune notification, une
 * action validée laisse toujours la sienne.
 *
 * Idempotence : index unique (destinataire, dedupe_key) + INSERT IGNORE (`skipDuplicates`) —
 * une action rejouée ou deux transactions concurrentes ne créent jamais de doublon.
 * Textes courts : événement, tâche et horaire, jamais l'identité ni le motif d'un tiers.
 */
export interface NotificationInput {
  userId: number;
  kind: notification_kind;
  title: string;
  body: string;
  /** Chemin interne (commence par « / ») */
  link: string;
  resourceType: string;
  resourceId: number;
  eventId: number | null;
  dedupeKey: string;
}

export async function notify(
  tx: Tx,
  items: NotificationInput[],
  actorId?: number,
): Promise<number> {
  const rows = items
    // Jamais à l'auteur de sa propre action
    .filter((n) => n.userId !== actorId)
    .filter((n) => n.link.startsWith('/') && !n.link.startsWith('//'))
    .map((n) => ({
      user_id: n.userId,
      kind: n.kind,
      title: n.title.slice(0, 160),
      body: n.body.slice(0, 500),
      link: n.link.slice(0, 255),
      resource_type: n.resourceType,
      resource_id: n.resourceId,
      event_id: n.eventId,
      dedupe_key: n.dedupeKey.slice(0, 120),
    }));
  if (rows.length === 0) return 0;
  const { count } = await tx.notification.createMany({
    data: rows,
    skipDuplicates: true,
  });
  return count;
}

/** Équipe d'un événement : propriétaire et gestionnaires de l'association, comptes actifs. */
export async function eventTeam(tx: Tx, eventId: number): Promise<number[]> {
  const event = await tx.event.findUnique({
    where: { id: eventId },
    select: {
      organization: {
        select: {
          user: { select: { id: true, deleted_at: true } },
          organization_manager: {
            select: { user: { select: { id: true, deleted_at: true } } },
          },
        },
      },
    },
  });
  const org = event?.organization;
  if (!org) return [];
  const people = [org.user, ...org.organization_manager.map((m) => m.user)];
  return [...new Set(people.filter((u) => !u.deleted_at).map((u) => u.id))];
}

export interface SlotContext {
  eventId: number;
  eventName: string;
  taskName: string;
  period: string;
}

/** Libellés d'un créneau (événement, tâche, horaire dans le fuseau de l'événement). */
export async function slotContext(
  tx: Tx,
  slotId: number,
): Promise<SlotContext | null> {
  const slot = await tx.task_slot.findUnique({
    where: { id: slotId },
    select: {
      start: true,
      end: true,
      task: {
        select: {
          name: true,
          event: { select: { id: true, name: true, timezone: true } },
        },
      },
    },
  });
  if (!slot) return null;
  return {
    eventId: slot.task.event.id,
    eventName: slot.task.event.name ?? 'Événement',
    taskName: slot.task.name,
    period: formatPeriod(slot.start, slot.end, slot.task.event.timezone),
  };
}

export const describeSlot = (c: SlotContext) =>
  `${c.eventName} · ${c.taskName} · ${c.period}`;
