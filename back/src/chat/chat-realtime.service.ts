import { Injectable, Logger } from '@nestjs/common';
import type { Namespace, Socket } from 'socket.io';
import { PrismaService } from 'prisma/prisma.service';
import { ChatAccessService } from './chat-access.service';

/** Données d'un socket authentifié (jamais fournies par le client). */
export interface ChatSocketData {
  userId: number;
  role: string;
  /** Expiration du jeton d'accès (ms) */
  expiresAt: number;
  /** Salons abonnés : roomId → eventId */
  rooms: Map<number, number>;
}

export const roomChannel = (roomId: number) => `room:${roomId}`;
export const userChannel = (userId: number) => `user:${userId}`;

/**
 * Diffusion temps réel APRÈS validation des transactions (lot 7b). Aucun envoi sur la seule
 * appartenance au canal Socket.IO : à chaque diffusion, les participants autorisés sont recalculés
 * (`roomMembers`) et les sessions revérifiées ; un socket qui a perdu ses droits est retiré du
 * canal et prévenu (`room:revoked`), une session révoquée est déconnectée.
 */
@Injectable()
export class ChatRealtimeService {
  private readonly logger = new Logger(ChatRealtimeService.name);
  private server: Namespace | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
  ) {}

  attach(server: Namespace) {
    this.server = server;
  }

  get attached() {
    return this.server !== null;
  }

  socketsOf(channel: string): Socket[] {
    if (!this.server) return [];
    const ids = this.server.adapter.rooms.get(channel);
    if (!ids) return [];
    return [...ids]
      .map((id) => this.server!.sockets.get(id))
      .filter((s): s is Socket => !!s);
  }

  allSockets(): Socket[] {
    return this.server ? [...this.server.sockets.values()] : [];
  }

  /** Comptes dont la session n'est plus valide (supprimé, rôle changé, déconnexion). */
  async revokedUsers(sockets: Socket[]): Promise<Set<number>> {
    const byUser = new Map<number, string>();
    for (const s of sockets) {
      const d = s.data as ChatSocketData;
      byUser.set(d.userId, d.role);
    }
    if (byUser.size === 0) return new Set();
    const rows = await this.prisma.user.findMany({
      where: { id: { in: [...byUser.keys()] } },
      select: {
        id: true,
        role: true,
        refreshToken: true,
        deleted_at: true,
        suspended_at: true,
      },
    });
    const ok = new Set(
      rows
        .filter(
          (u) =>
            !u.deleted_at &&
            !u.suspended_at &&
            !!u.refreshToken &&
            u.role === byUser.get(u.id),
        )
        .map((u) => u.id),
    );
    return new Set([...byUser.keys()].filter((id) => !ok.has(id)));
  }

  /** Ferme un socket dont la session est révoquée ou expirée. */
  kick(socket: Socket, reason: 'auth:expired' | 'auth:revoked') {
    socket.emit(reason);
    socket.disconnect(true);
  }

  /** Lot 7i : suspension — tous les sockets du compte fermés immédiatement. */
  disconnectUser(userId: number) {
    for (const s of this.socketsOf(userChannel(userId)))
      this.kick(s, 'auth:revoked');
  }

  /** Lot 7h : exclusion — le compte quitte immédiatement le canal du salon. */
  revokeUserFromRoom(userId: number, roomId: number) {
    for (const s of this.socketsOf(userChannel(userId)))
      if ((s.data as ChatSocketData).rooms.has(roomId))
        this.revokeRoom(s, roomId);
  }

  revokeRoom(socket: Socket, roomId: number) {
    const d = socket.data as ChatSocketData;
    d.rooms.delete(roomId);
    void socket.leave(roomChannel(roomId));
    socket.emit('room:revoked', { roomId });
  }

  /**
   * Diffusion à un salon : seuls les sockets abonnés dont le compte est ENCORE participant
   * autorisé reçoivent l'événement ; `except` = auteur (déjà servi par la réponse REST, mais
   * ses autres onglets reçoivent le message).
   */
  async toRoom(
    eventId: number,
    roomId: number,
    event: string,
    payload: unknown,
    options: { exceptSocketUser?: number } = {},
  ) {
    const sockets = this.socketsOf(roomChannel(roomId));
    if (sockets.length === 0) return;
    try {
      const [members, revoked] = await Promise.all([
        this.access.roomMembers(eventId),
        this.revokedUsers(sockets),
      ]);
      for (const s of sockets) {
        const d = s.data as ChatSocketData;
        if (revoked.has(d.userId) || Date.now() >= d.expiresAt) {
          this.kick(s, revoked.has(d.userId) ? 'auth:revoked' : 'auth:expired');
          continue;
        }
        if (!members?.roles.has(d.userId)) {
          this.revokeRoom(s, roomId);
          continue;
        }
        if (options.exceptSocketUser === d.userId && event === 'typing')
          continue;
        s.emit(event, payload);
      }
    } catch {
      this.logger.warn(`Diffusion interrompue (salon #${roomId})`);
    }
  }

  /** Signal à tous les sockets d'un compte (non-lus, cloche) : aucune donnée d'un tiers. */
  toUser(userId: number, event: string, payload: unknown) {
    if (!this.server) return;
    this.server.to(userChannel(userId)).emit(event, payload);
  }

  toUsers(userIds: Iterable<number>, event: string, payload: unknown) {
    for (const id of new Set(userIds)) this.toUser(id, event, payload);
  }
}
