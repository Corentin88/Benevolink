import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  email_outbox_status,
  event_status,
  reconfirmation_status,
  task_slot_status,
  waitlist_offer_status,
  type notification_kind,
} from 'prisma/generated/prisma/enums';
import { formatInstant } from 'src/mail/templates';
import { describeSlot, notify, slotContext } from './notify';

type Db = Prisma.TransactionClient | PrismaService;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const REMINDERS = {
  /** Fréquence du traitement */
  intervalMs: 60_000,
  /** Rappel de mission : 24 h (durée réelle, indépendante des changements d'heure) avant le début */
  missionLeadMs: DAY,
  /**
   * Rattrapage après un arrêt : un rappel dû il y a moins de 3 h part encore ; au-delà il est
   * abandonné. Au premier démarrage, seuls les créneaux commençant dans 21 à 24 h sont rappelés
   * (aucune génération rétroactive massive).
   */
  missionCatchUpMs: 3 * HOUR,
  /** Rappel de proposition de place : 1 h avant l'expiration… */
  offerLeadMs: HOUR,
  /** …jamais à moins de 15 min de l'expiration ni du début du créneau… */
  offerMinRemainingMs: 15 * 60_000,
  /** …et seulement pour une proposition d'au moins 3 h (une offre courte vient d'être notifiée) */
  offerMinDurationMs: 3 * HOUR,
  /** Rappels créés par passage (garde-fou) */
  batchSize: 200,
  /** Conservation des notifications internes */
  retentionMs: 90 * DAY,
  /** Demandes d'examen organisateur non lues : conservées jusqu'à un an */
  reviewRetentionMs: 365 * DAY,
  purgeEveryMs: HOUR,
  purgeBatch: 500,
};

/** Événement où une mission peut encore avoir lieu. */
const LIVE_EVENT = [event_status.published, event_status.in_progress];

/** Notifications d'examen organisateur, gardées tant qu'elles ne sont pas lues (≤ 1 an). */
const REVIEW_KINDS: notification_kind[] = [
  'late_withdrawal_review',
  'attendance_claim_received',
];

const missionKey = (assignmentId: number, start: Date) =>
  `mission-reminder:${assignmentId}:${Math.floor(start.getTime() / 1000)}`;
const offerKey = (offerId: number) => `offer-reminder:${offerId}`;

/** Engagement rappelable : actif, créneau et événement maintenus, aucune reconfirmation en attente. */
const remindableAssignment = (
  now: Date,
  start?: Date | Prisma.DateTimeFilter,
): Prisma.task_assignWhereInput => ({
  status: assignment_status.active,
  user: { deleted_at: null },
  reconfirmations: { none: { status: reconfirmation_status.pending } },
  slot: {
    AND: [{ start: { gt: now } }, ...(start ? [{ start }] : [])],
    status: { not: task_slot_status.cancelled },
    task: { event: { status: { in: LIVE_EVENT } } },
  },
});

const remindableOffer = (
  now: Date,
  expiresBefore?: Date,
): Prisma.waitlist_offerWhereInput => ({
  status: waitlist_offer_status.pending,
  expires_at: {
    gt: new Date(now.getTime() + REMINDERS.offerMinRemainingMs),
    ...(expiresBefore ? { lte: expiresBefore } : {}),
  },
  application: { user: { deleted_at: null } },
  slot: {
    start: { gt: new Date(now.getTime() + REMINDERS.offerMinRemainingMs) },
    status: { not: task_slot_status.cancelled },
    task: { event: { status: { in: LIVE_EVENT } } },
  },
});

/**
 * Validité métier d'un rappel juste avant l'envoi de son e-mail (outbox) : affectation annulée,
 * créneau déplacé ou commencé, reconfirmation en attente, proposition traitée ou expirée → le
 * rappel est obsolète et n'est pas envoyé.
 */
export async function reminderStillValid(
  db: Db,
  n: { kind: notification_kind; resource_id: number; dedupe_key: string },
  now = new Date(),
): Promise<boolean> {
  if (n.kind === 'mission_reminder') {
    const start = Number(n.dedupe_key.split(':')[2]) * 1000;
    if (!Number.isFinite(start) || start <= now.getTime()) return false;
    const found = await db.task_assign.count({
      where: {
        id: n.resource_id,
        ...remindableAssignment(now, new Date(start)),
      },
    });
    return found > 0;
  }
  if (n.kind === 'waitlist_offer_reminder') {
    const found = await db.waitlist_offer.count({
      where: { id: n.resource_id, ...remindableOffer(now) },
    });
    return found > 0;
  }
  return true;
}

export interface ReminderRunResult {
  missions: number;
  offers: number;
}

/**
 * Rappels automatiques et conservation des notifications (lot 5c, BL-NOTIF-*).
 *
 * - Pas de file de rappels préparée à l'avance : chaque passage cherche les rappels DUS
 *   maintenant ; un report ou une annulation ne laisse donc aucun rappel à invalider, et un
 *   redémarrage reprend simplement au passage suivant.
 * - Idempotence persistante : clé de déduplication unique par (destinataire, rappel) ; la clé
 *   d'un rappel de mission inclut l'heure de début, si bien qu'un créneau déplacé produit un
 *   rappel pour le nouvel horaire. Deux passages ou deux instances concurrents ne créent jamais
 *   de doublon (index unique + verrou de la ligne métier dans la transaction).
 * - Le rappel est écrit via `notify()` : notification interne + e-mail en outbox selon les
 *   préférences, revérifiées avec la validité métier au moment de l'envoi.
 */
@Injectable()
export class ReminderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReminderService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastPurge = 0;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.tick(), REMINDERS.intervalMs);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      await this.runDue(now);
      if (now.getTime() - this.lastPurge >= REMINDERS.purgeEveryMs) {
        this.lastPurge = now.getTime();
        await this.purge(now);
      }
    } catch {
      this.logger.warn('Traitement des rappels interrompu');
    } finally {
      this.running = false;
    }
  }

  async runDue(now = new Date()): Promise<ReminderRunResult> {
    return {
      missions: await this.missionReminders(now),
      offers: await this.offerReminders(now),
    };
  }

  /** Rappels de mission dus : début du créneau dans ]24 h − 3 h ; 24 h]. */
  async missionReminders(now = new Date()): Promise<number> {
    const from = new Date(
      now.getTime() + REMINDERS.missionLeadMs - REMINDERS.missionCatchUpMs,
    );
    const to = new Date(now.getTime() + REMINDERS.missionLeadMs);
    const rows = await this.prisma.task_assign.findMany({
      where: remindableAssignment(now, { gt: from, lte: to }),
      orderBy: { slot: { start: 'asc' } },
      take: REMINDERS.batchSize,
      select: {
        id: true,
        user_id: true,
        created_at: true,
        slot_id: true,
        slot: { select: { start: true } },
        reconfirmations: {
          where: { status: reconfirmation_status.accepted },
          orderBy: { responded_at: 'desc' },
          take: 1,
          select: { responded_at: true },
        },
      },
    });
    const due = rows.filter((a) => {
      if (!a.slot || a.slot_id === null) return false;
      const dueAt = a.slot.start.getTime() - REMINDERS.missionLeadMs;
      // Affectation (ou nouvel horaire accepté) obtenue après l'échéance : le bénévole vient
      // d'être informé, pas de rappel « 24 h » rétroactif
      if (a.created_at.getTime() > dueAt) return false;
      const accepted = a.reconfirmations[0]?.responded_at;
      return !(accepted && accepted.getTime() > dueAt);
    });
    const fresh = await this.withoutExisting(
      due.map((a) => ({
        item: a,
        userId: a.user_id,
        key: missionKey(a.id, a.slot!.start),
      })),
    );
    let created = 0;
    for (const { item: a, key } of fresh) {
      created += await this.prisma.$transaction(
        async (tx) => {
          // Verrou de l'affectation : une annulation concurrente passe avant ou après, jamais
          // pendant ; état relu sous verrou
          await tx.$queryRaw`SELECT id FROM task_assign WHERE id = ${a.id} FOR UPDATE`;
          const still = await tx.task_assign.count({
            where: { id: a.id, ...remindableAssignment(now, a.slot!.start) },
          });
          if (!still) return 0;
          const ctx = await slotContext(tx, a.slot_id!);
          if (!ctx) return 0;
          return notify(tx, [
            {
              userId: a.user_id,
              kind: 'mission_reminder',
              title: 'Rappel : votre mission approche',
              body: `Votre mission commence bientôt : ${describeSlot(ctx)}.`,
              link: '/mes-candidatures',
              resourceType: 'assignment',
              resourceId: a.id,
              eventId: ctx.eventId,
              dedupeKey: key,
              emailDetails: [
                `Horaires indiqués dans le fuseau de l’événement (${ctx.timeZone}).`,
                'En cas d’empêchement, signalez-le au plus vite depuis « Mes candidatures ».',
              ],
            },
          ]);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    }
    return created;
  }

  /** Rappels de proposition de place : 1 h avant l'expiration, offres d'au moins 3 h. */
  async offerReminders(now = new Date()): Promise<number> {
    const to = new Date(now.getTime() + REMINDERS.offerLeadMs);
    const rows = await this.prisma.waitlist_offer.findMany({
      where: remindableOffer(now, to),
      orderBy: { expires_at: 'asc' },
      take: REMINDERS.batchSize,
      select: {
        id: true,
        slot_id: true,
        offered_at: true,
        expires_at: true,
        application: { select: { user_id: true } },
      },
    });
    const due = rows.filter(
      (o) =>
        o.expires_at.getTime() - o.offered_at.getTime() >=
        REMINDERS.offerMinDurationMs,
    );
    const fresh = await this.withoutExisting(
      due.map((o) => ({
        item: o,
        userId: o.application.user_id,
        key: offerKey(o.id),
      })),
    );
    let created = 0;
    for (const { item: o, key } of fresh) {
      created += await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM waitlist_offer WHERE id = ${o.id} FOR UPDATE`;
          const still = await tx.waitlist_offer.count({
            where: { id: o.id, ...remindableOffer(new Date()) },
          });
          if (!still) return 0;
          const ctx = await slotContext(tx, o.slot_id);
          if (!ctx) return 0;
          return notify(tx, [
            {
              userId: o.application.user_id,
              kind: 'waitlist_offer_reminder',
              title: 'Rappel : une place vous attend',
              body: `La place proposée expire bientôt : ${describeSlot(ctx)}. Réponse attendue avant le ${formatInstant(o.expires_at, ctx.timeZone)}.`,
              link: '/mes-candidatures',
              resourceType: 'waitlist_offer',
              resourceId: o.id,
              eventId: ctx.eventId,
              dedupeKey: key,
            },
          ]);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    }
    return created;
  }

  /** Écarte les rappels déjà créés (évite une transaction inutile à chaque passage). */
  private async withoutExisting<T>(
    list: { item: T; userId: number; key: string }[],
  ) {
    if (list.length === 0) return list;
    const existing = await this.prisma.notification.findMany({
      where: {
        OR: list.map((r) => ({ user_id: r.userId, dedupe_key: r.key })),
      },
      select: { user_id: true, dedupe_key: true },
    });
    const seen = new Set(existing.map((n) => `${n.user_id}|${n.dedupe_key}`));
    return list.filter((r) => !seen.has(`${r.userId}|${r.key}`));
  }

  /**
   * Conservation : notifications internes supprimées après 90 jours. Jamais supprimées :
   * celles dont l'e-mail est encore en attente ou en cours d'envoi, et les demandes d'examen
   * organisateur non lues de moins d'un an. Les historiques métier (candidatures, affectations,
   * reconfirmations, pointages, karma) ne sont pas concernés : la notification n'en est qu'un
   * reflet.
   */
  async purge(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - REMINDERS.retentionMs);
    const reviewCutoff = new Date(now.getTime() - REMINDERS.reviewRetentionMs);
    const where: Prisma.notificationWhereInput = {
      created_at: { lt: cutoff },
      OR: [
        { email: { is: null } },
        {
          email: {
            status: {
              notIn: [email_outbox_status.pending, email_outbox_status.sending],
            },
          },
        },
      ],
      NOT: {
        kind: { in: REVIEW_KINDS },
        read_at: null,
        created_at: { gte: reviewCutoff },
      },
    };
    let total = 0;
    // Lots bornés : pas de suppression massive en une transaction
    for (let i = 0; i < 20; i++) {
      const ids = (
        await this.prisma.notification.findMany({
          where,
          select: { id: true },
          orderBy: { id: 'asc' },
          take: REMINDERS.purgeBatch,
        })
      ).map((n) => n.id);
      if (ids.length === 0) break;
      total += (
        await this.prisma.notification.deleteMany({
          where: { id: { in: ids }, ...where },
        })
      ).count;
      if (ids.length < REMINDERS.purgeBatch) break;
    }
    return total;
  }
}
