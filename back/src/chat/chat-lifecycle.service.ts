import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import { event_status } from 'prisma/generated/prisma/enums';
import { NotificationInput, notify } from 'src/notification/notify';
import { ChatAccessService } from './chat-access.service';
import { ChatPurgeService } from './chat-purge.service';
import { digestDue } from './chat-message-rules';
import { CHAT_EXPIRY_MS } from './chat-rules';

const MINUTE = 60_000;
/** Passage : avertissements chaque minute, récapitulatifs toutes les 10 minutes */
const TICK_MS = MINUTE;
const DIGEST_EVERY_TICKS = 10;
/** Lot 7i : purge J+7 et dossiers échus (accès déjà bloqué à l'échéance) — toutes les heures */
const PURGE_EVERY_TICKS = 60;

const RC = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };

/** Date de suppression lisible dans le fuseau de l'événement. */
export function formatExpiry(date: Date, timeZone: string) {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/**
 * Échéances du chat (lot 7f) :
 * - avertissement unique (interne + e-mail) dès la fin effective ou l'annulation, avec la date
 *   RÉELLE de suppression (J+7). Échéance changée (report, réouverture puis nouvelle clôture) =
 *   nouvel avertissement ; clé de déduplication par échéance ;
 * - récapitulatif e-mail des non-lus (jamais / horaire / quotidien par défaut / hebdomadaire),
 *   salons silencieux exclus, rien si rien de nouveau depuis le dernier récapitulatif.
 * La purge physique reste au lot 7i ; l'accès est déjà bloqué à l'échéance (`chatTimeline`).
 */
@Injectable()
export class ChatLifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatLifecycleService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticks = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly purge: ChatPurgeService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.warnExpiries();
      const tick = this.ticks++;
      if (tick % DIGEST_EVERY_TICKS === 0) await this.sendDigests();
      if (tick % PURGE_EVERY_TICKS === 0) await this.purge.run();
    } catch {
      this.logger.warn('Échéances du chat interrompues');
    } finally {
      this.running = false;
    }
  }

  /** Avertissements dus ; un salon en échec n'empêche pas les suivants. */
  async warnExpiries(now = new Date()) {
    const cutoff = new Date(now.getTime() - CHAT_EXPIRY_MS - 24 * 3_600_000);
    const rooms = await this.prisma.chat_room.findMany({
      where: {
        event: {
          OR: [
            { status: event_status.cancelled, cancelled_at: { gt: cutoff } },
            { status: event_status.end, closed_at: { gt: cutoff } },
          ],
        },
      },
      select: { id: true, event_id: true, expiry_notice_for: true },
    });
    let sent = 0;
    for (const room of rooms) {
      try {
        if (await this.warnRoom(room.id, room.event_id, now)) sent++;
      } catch {
        this.logger.warn(
          `Avertissement d'expiration non envoyé (salon #${room.id})`,
        );
      }
    }
    return sent;
  }

  private async warnRoom(roomId: number, eventId: number, now: Date) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        { expiry_notice_for: Date | null }[]
      >`SELECT expiry_notice_for FROM chat_room WHERE id = ${roomId} FOR UPDATE`;
      const members = await this.access.roomMembers(eventId, tx, now);
      const t = members?.timeline;
      if (
        !members ||
        !t?.expiresAt ||
        !t.effectiveEndAt ||
        t.effectiveEndAt.getTime() > now.getTime() ||
        t.expiresAt.getTime() <= now.getTime()
      )
        return false;
      const expiresAt = new Date(
        Math.floor(t.expiresAt.getTime() / 1000) * 1000,
      );
      if (locked[0]?.expiry_notice_for?.getTime() === expiresAt.getTime())
        return false;
      await tx.chat_room.update({
        where: { id: roomId },
        data: { expiry_notice_for: expiresAt },
      });
      const event = await tx.event.findUniqueOrThrow({
        where: { id: eventId },
        select: { name: true, timezone: true },
      });
      const when = formatExpiry(expiresAt, event.timezone);
      const name = (event.name ?? 'Événement').slice(0, 80);
      await notify(
        tx,
        [...members.roles.keys()].map(
          (userId): NotificationInput => ({
            userId,
            kind: 'chat_expiry_warning',
            title: 'Conversation bientôt supprimée',
            body: `La conversation « ${name} » sera supprimée le ${when}. Elle reste consultable jusque-là.`,
            link: `/mes-conversations/${roomId}`,
            resourceType: 'chat_room',
            resourceId: roomId,
            eventId,
            dedupeKey: `chat-expiry:${roomId}:${expiresAt.getTime() / 1000}`,
            email: true,
          }),
        ),
      );
      return true;
    }, RC);
  }

  /**
   * Récapitulatifs dus. Candidats : salons actifs depuis 8 jours. Pour chaque participant
   * autorisé non silencieux, messages d'autrui non lus ET postérieurs au dernier récapitulatif.
   * Une notification `chat_digest` (hors cloche) + e-mail sans contenu, adresse vérifiée.
   */
  async sendDigests(now = new Date()) {
    const since = new Date(now.getTime() - 8 * 24 * 3_600_000);
    const rooms = await this.prisma.chat_room.findMany({
      where: { last_message_at: { gt: since } },
      select: { id: true, event_id: true },
    });
    const perUser = new Map<
      number,
      { roomId: number; count: number; maxId: number }[]
    >();
    for (const room of rooms) {
      const members = await this.access.roomMembers(
        room.event_id,
        this.prisma,
        now,
      );
      if (!members || members.roles.size === 0) continue;
      const ids = [...members.roles.keys()];
      const rows = await this.prisma.$queryRaw<
        { user_id: number; n: bigint; max_id: number }[]
      >`
        SELECT u.user_id, COUNT(m.id) AS n, MAX(m.id) AS max_id
        FROM (${Prisma.join(
          ids.map((id) => Prisma.sql`SELECT ${id} AS user_id`),
          ' UNION ALL ',
        )}) u
        JOIN chat_message m ON m.room_id = ${room.id}
        LEFT JOIN chat_member_state s ON s.room_id = ${room.id} AND s.user_id = u.user_id
        WHERE m.id > GREATEST(COALESCE(s.last_read_message_id, 0), COALESCE(s.digest_message_id, 0))
          AND (m.author_id IS NULL OR m.author_id <> u.user_id)
          AND m.deleted_at IS NULL AND m.removed_at IS NULL
          AND COALESCE(s.muted, false) = false
        GROUP BY u.user_id`;
      for (const r of rows) {
        const list = perUser.get(Number(r.user_id)) ?? [];
        list.push({
          roomId: room.id,
          count: Number(r.n),
          maxId: Number(r.max_id),
        });
        perUser.set(Number(r.user_id), list);
      }
    }
    if (perUser.size === 0) return 0;
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: [...perUser.keys()] },
        deleted_at: null,
        demo_key: null,
        email_verified_at: { not: null },
      },
      select: { id: true },
    });
    const prefs = new Map(
      (
        await this.prisma.chat_preference.findMany({
          where: { user_id: { in: users.map((u) => u.id) } },
          select: { user_id: true, digest: true, digest_sent_at: true },
        })
      ).map((p) => [p.user_id, p]),
    );
    let sent = 0;
    for (const { id: userId } of users) {
      const pref = prefs.get(userId);
      if (
        !digestDue(pref?.digest ?? 'daily', pref?.digest_sent_at ?? null, now)
      )
        continue;
      const items = perUser.get(userId)!;
      const total = items.reduce((a, b) => a + b.count, 0);
      if (total === 0) continue;
      const maxId = Math.max(...items.map((i) => i.maxId));
      try {
        await this.prisma.$transaction(async (tx) => {
          const dedupe = `chat-digest:${maxId}`;
          const existing = await tx.notification.findUnique({
            where: {
              user_id_dedupe_key: { user_id: userId, dedupe_key: dedupe },
            },
            select: { id: true },
          });
          if (existing) return;
          await tx.notification.createMany({
            data: [
              {
                user_id: userId,
                kind: 'chat_digest',
                title: 'Messages non lus',
                body: `${total} nouveau${total > 1 ? 'x' : ''} message${total > 1 ? 's' : ''} non lu${total > 1 ? 's' : ''} dans ${items.length} conversation${items.length > 1 ? 's' : ''}.`,
                link: '/mes-conversations',
                resource_type: 'chat_digest',
                resource_id: maxId,
                event_id: null,
                dedupe_key: dedupe,
                // Hors cloche : récapitulatif e-mail seulement
                read_at: now,
              },
            ],
            skipDuplicates: true,
          });
          const notification = await tx.notification.findUniqueOrThrow({
            where: {
              user_id_dedupe_key: { user_id: userId, dedupe_key: dedupe },
            },
            select: { id: true },
          });
          await tx.email_outbox.createMany({
            data: [{ notification_id: notification.id }],
            skipDuplicates: true,
          });
          for (const i of items)
            await tx.$executeRaw`
              INSERT INTO chat_member_state (room_id, user_id, last_read_message_id, muted, digest_message_id, updated_at)
              VALUES (${i.roomId}, ${userId}, 0, false, ${i.maxId}, NOW(3))
              ON DUPLICATE KEY UPDATE
                digest_message_id = GREATEST(digest_message_id, VALUES(digest_message_id)),
                updated_at = NOW(3)`;
          await tx.chat_preference.upsert({
            where: { user_id: userId },
            create: { user_id: userId, digest_sent_at: now },
            update: { digest_sent_at: now },
          });
        }, RC);
        sent++;
      } catch {
        this.logger.warn(`Récapitulatif non préparé (compte #${userId})`);
      }
    }
    return sent;
  }
}
