import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { AuthUser } from 'src/auth/access/resource-access.service';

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
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
        ...(query.unread ? { read_at: null } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: SELECT,
    });
    const items = rows.slice(0, take);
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
}
