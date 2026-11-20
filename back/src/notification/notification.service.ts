import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { ACTION_KINDS, openActionIds } from './action-state';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { type NotificationPreferences, toPreferences } from './preferences';

export const NOTIFICATION_PAGE_MAX = 50;

const SELECT = {
  id: true,
  kind: true,
  title: true,
  body: true,
  link: true,
  resource_type: true,
  resource_id: true,
  event_id: true,
  dedupe_key: true,
  created_at: true,
  read_at: true,
} as const;

/**
 * Lecture des notifications internes (lot 5a). Le destinataire est toujours le compte connecté
 * (`user.userId` issu du jeton), jamais un identifiant transmis par le client.
 */
@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService) {}

  /** Historique paginé par curseur (id décroissant = plus récentes d'abord). */
  async list(
    user: AuthUser,
    query: { cursor?: number; limit?: number; unread?: boolean },
  ) {
    const take = Math.min(
      Math.max(query.limit ?? 20, 1),
      NOTIFICATION_PAGE_MAX,
    );
    const rows = await this.prisma.notification.findMany({
      where: {
        user_id: user.userId,
        // Lot 7f : récapitulatif e-mail du chat, jamais présenté dans la cloche
        kind: { not: 'chat_digest' },
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
        ...(query.unread ? { read_at: null } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: SELECT,
    });
    const page = rows.slice(0, take);
    // Lot 5d : action encore réalisable (null = notification d'information)
    const open = await openActionIds(this.prisma, page);
    const items = page.map(({ dedupe_key: _key, ...n }) => ({
      ...n,
      actionable: ACTION_KINDS.has(n.kind) ? open.has(n.id) : null,
    }));
    return {
      items,
      nextCursor: rows.length > take ? items[items.length - 1].id : null,
      unread: await this.unreadCount(user),
    };
  }

  unreadCount(user: AuthUser) {
    return this.prisma.notification.count({
      where: { user_id: user.userId, read_at: null },
    });
  }

  /** Marque une notification lue (idempotent) ; celle d'un autre compte est introuvable. */
  async markRead(id: number, user: AuthUser) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, user_id: user.userId, read_at: null },
      data: { read_at: new Date() },
    });
    if (count === 0) {
      const own = await this.prisma.notification.count({
        where: { id, user_id: user.userId },
      });
      if (!own) throw new NotFoundException('Notification introuvable');
    }
    return { unread: await this.unreadCount(user) };
  }

  async markAllRead(user: AuthUser) {
    const { count } = await this.prisma.notification.updateMany({
      where: { user_id: user.userId, read_at: null },
      data: { read_at: new Date() },
    });
    return { marked: count, unread: 0 };
  }

  /** Préférences du compte connecté ; ligne absente = valeurs par défaut (tout activé). */
  async getPreferences(user: AuthUser): Promise<NotificationPreferences> {
    return toPreferences(
      await this.prisma.notification_preference.findUnique({
        where: { user_id: user.userId },
      }),
    );
  }

  /** Mise à jour partielle (idempotente) ; seuls les envois facultatifs sont concernés. */
  async updatePreferences(
    user: AuthUser,
    patch: Partial<NotificationPreferences>,
  ): Promise<NotificationPreferences> {
    const data = {
      ...(patch.missionReminderEmail !== undefined && {
        mission_reminder_email: patch.missionReminderEmail,
      }),
      ...(patch.offerReminderEmail !== undefined && {
        offer_reminder_email: patch.offerReminderEmail,
      }),
      ...(patch.infoEmail !== undefined && { info_email: patch.infoEmail }),
      ...(patch.infoInApp !== undefined && { info_in_app: patch.infoInApp }),
      ...(patch.followedPublication !== undefined && {
        followed_publication: patch.followedPublication,
      }),
      ...(patch.favoriteSeat !== undefined && {
        favorite_seat: patch.favoriteSeat,
      }),
      ...(patch.favoriteChange !== undefined && {
        favorite_change: patch.favoriteChange,
      }),
      ...(patch.favoriteReminder !== undefined && {
        favorite_reminder: patch.favoriteReminder,
      }),
      ...(patch.discoveryEmail !== undefined && {
        discovery_email: patch.discoveryEmail,
      }),
    };
    return toPreferences(
      await this.prisma.notification_preference.upsert({
        where: { user_id: user.userId },
        create: { user_id: user.userId, ...data },
        update: data,
      }),
    );
  }
}
