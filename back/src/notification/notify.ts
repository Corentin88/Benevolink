import type { Prisma } from 'prisma/generated/prisma/client';
import type { notification_kind } from 'prisma/generated/prisma/enums';
import { formatPeriod } from 'src/mail/templates';
import { isDemoAddress } from 'src/public-demo/demo-address';
import { loadPreferences, wantsEmail, wantsInApp } from './preferences';

type Tx = Prisma.TransactionClient;

/**
 * Écriture des notifications internes (lot 5a). Appelée DANS la transaction de l'opération
 * métier : une action annulée (erreur, conflit, rollback) ne laisse aucune notification, une
 * action validée laisse toujours la sienne.
 *
 * Idempotence : index unique (destinataire, dedupe_key) + INSERT IGNORE (`skipDuplicates`) —
 * une action rejouée ou deux transactions concurrentes ne créent jamais de doublon.
 * Textes courts : événement, tâche et horaire, jamais l'identité ni le motif d'un tiers.
 *
 * Lot 5b : chaque notification NOUVELLE produit aussi, dans la même transaction, son e-mail en
 * attente (`email_outbox`, unique par notification). Une notification déjà présente (rejeu,
 * transaction concurrente, notification antérieure au lot 5b) ne crée jamais d'e-mail.
 *
 * Lot 5c : canal décidé par `wantsEmail()` / `wantsInApp()` (préférences du destinataire), puis
 * préférence revérifiée par l'outbox au moment de l'envoi.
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
  /** Lignes ajoutées au seul e-mail (horaire précédent, motif) : destinées au destinataire. */
  emailDetails?: string[];
  /**
   * Lot 7f : canal e-mail décidé par l'appelant (préférences de chat, silencieux). `false` =
   * jamais d'e-mail ; `true` = e-mail sauf type interne seul. Absent = règle du lot 5c.
   */
  email?: boolean;
}

const keyOf = (userId: number, dedupeKey: string) => `${userId}|${dedupeKey}`;

export async function notify(
  tx: Tx,
  items: NotificationInput[],
  actorId?: number,
): Promise<number> {
  const candidates = items
    // Jamais à l'auteur de sa propre action
    .filter((n) => n.userId !== actorId)
    .filter((n) => n.link.startsWith('/') && !n.link.startsWith('//'));
  if (candidates.length === 0) return 0;
  // Lot 5c : préférences lues dans la transaction (informations facultatives, e-mails)
  const prefs = await loadPreferences(
    tx,
    candidates.map((n) => n.userId),
  );
  const accepted = candidates.filter((n) =>
    wantsInApp(n.kind, prefs.get(n.userId)!),
  );
  const rows = accepted.map((n) => ({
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
  const keys = rows.map((r) => ({
    user_id: r.user_id,
    dedupe_key: r.dedupe_key,
  }));
  // Notifications déjà présentes : aucune nouvelle intention d'envoi pour elles
  const existing = new Set(
    (
      await tx.notification.findMany({
        where: { OR: keys },
        select: { user_id: true, dedupe_key: true },
      })
    ).map((n) => keyOf(n.user_id, n.dedupe_key)),
  );
  const { count } = await tx.notification.createMany({
    data: rows,
    skipDuplicates: true,
  });
  const fresh = new Map<string, string[] | undefined>();
  rows.forEach((r, i) => {
    const key = keyOf(r.user_id, r.dedupe_key);
    const decided = accepted[i].email;
    if (
      !existing.has(key) &&
      decided !== false &&
      wantsEmail(r.kind, prefs.get(r.user_id)!)
    )
      fresh.set(key, accepted[i].emailDetails);
  });
  if (count > 0 && fresh.size > 0) {
    const created = await tx.notification.findMany({
      where: {
        OR: keys.filter((k) => fresh.has(keyOf(k.user_id, k.dedupe_key))),
        user: { demo_key: null },
      },
      select: {
        id: true,
        user_id: true,
        dedupe_key: true,
        user: { select: { mail: true } },
      },
    });
    const outbox = created
      .filter((n) => !isDemoAddress(n.user.mail))
      .map((n) => {
        const details = fresh
          .get(keyOf(n.user_id, n.dedupe_key))
          ?.map((line) => line.slice(0, 300))
          .slice(0, 4);
        return {
          notification_id: n.id,
          ...(details?.length ? { details } : {}),
        };
      });
    // Unique par notification : une transaction concurrente ne double jamais l'e-mail
    if (outbox.length)
      await tx.email_outbox.createMany({ data: outbox, skipDuplicates: true });
  }
  return count;
}

/**
 * Équipe d'un événement : propriétaire et gestionnaires de l'association, comptes actifs.
 * Lot 7f : `delegates` ajoute les délégués de CET événement (co-organisateurs actifs et principal
 * délégué) pour les notifications des fonctions qui leur sont confiées (candidatures, présences,
 * reconfirmations, évaluations des bénévoles) ; jamais pour l'association elle-même.
 */
export async function eventTeam(
  tx: Tx,
  eventId: number,
  options: { delegates?: boolean } = {},
): Promise<number[]> {
  const event = await tx.event.findUnique({
    where: { id: eventId },
    select: {
      principal_organizer_id: true,
      principal_delegated: true,
      co_organizers: {
        where: { active_user_id: { not: null } },
        select: { user_id: true },
      },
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
  const ids = people.filter((u) => !u.deleted_at).map((u) => u.id);
  if (options.delegates) {
    const delegated = [
      ...event.co_organizers.map((c) => c.user_id),
      ...(event.principal_delegated && event.principal_organizer_id !== null
        ? [event.principal_organizer_id]
        : []),
    ];
    if (delegated.length) {
      const active = await tx.user.findMany({
        where: { id: { in: delegated }, deleted_at: null },
        select: { id: true },
      });
      ids.push(...active.map((u) => u.id));
    }
  }
  return [...new Set(ids)];
}

export interface SlotContext {
  eventId: number;
  eventName: string;
  taskName: string;
  period: string;
  timeZone: string;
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
    timeZone: slot.task.event.timezone,
  };
}

export const describeSlot = (c: SlotContext) =>
  `${c.eventName} · ${c.taskName} · ${c.period}`;
