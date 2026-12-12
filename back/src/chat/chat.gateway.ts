import { Logger, OnModuleDestroy } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { PrismaService } from 'prisma/prisma.service';
import {
  SessionService,
  type AccessTokenPayload,
} from 'src/auth/session.service';
import { corsOrigins } from 'src/utils/cors-origins';
import { ChatAccessService } from './chat-access.service';
import { TYPING_TTL_MS, type PresenceStatus } from './chat-message-rules';
import { ChatPresenceService } from './chat-presence.service';
import {
  ChatRealtimeService,
  type ChatSocketData,
  roomChannel,
  userChannel,
} from './chat-realtime.service';

/** Revérification périodique des sessions, des droits par salon et de la présence */
const SWEEP_MS = 20_000;
/** Cloche temps réel : nouvelles notifications validées (repli : polling du front) */
const NOTIFICATION_POLL_MS = 5_000;
const MAX_SOCKETS_PER_USER = 10;
const MAX_ROOMS_PER_SOCKET = 50;
/** Droit d'écriture mis en cache pour l'indicateur de saisie seulement (signal éphémère) */
const TYPING_RIGHT_CACHE_MS = 3_000;

const allowedOrigin = (origin: string | undefined) =>
  !origin || corsOrigins(process.env.FRONTEND_URL).includes(origin);

type Ack = { ok: true; [key: string]: unknown } | { ok: false; code: string };

/**
 * Passerelle WebSocket du chat (lot 7b/7d). Lecture seule côté client : AUCUNE écriture métier
 * (messages, réactions, lecture passent par REST). Reçoit abonnements, saisie et activité.
 *
 * Authentification : jeton d'accès au handshake (`auth.token`), même vérification que l'API
 * (signature HS256 + session active). Expiration du jeton = déconnexion (`auth:expired`), le
 * client renouvelle sa session puis se reconnecte. Session révoquée (déconnexion, compte supprimé,
 * rôle changé) détectée à chaque diffusion et toutes les 20 s.
 */
@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: (
      origin: string | undefined,
      cb: (err: Error | null, ok?: boolean) => void,
    ) => cb(null, allowedOrigin(origin)),
    credentials: true,
  },
  maxHttpBufferSize: 16_384,
  pingInterval: 25_000,
  pingTimeout: 20_000,
})
export class ChatGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy
{
  private readonly logger = new Logger(ChatGateway.name);
  private server!: Namespace;
  private sweepTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private lastNotificationId = 0;
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();
  private readonly lastStatus = new Map<number, PresenceStatus>();
  private readonly typingRights = new Map<string, number>();
  private readonly identities = new Map<number, string>();

  constructor(
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly realtime: ChatRealtimeService,
    private readonly presence: ChatPresenceService,
  ) {}

  afterInit(server: Namespace) {
    this.server = server;
    this.realtime.attach(server);
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_MS);
    this.sweepTimer.unref();
    void this.initNotificationCursor().then(() => {
      this.pollTimer = setInterval(
        () => void this.pollNotifications(),
        NOTIFICATION_POLL_MS,
      );
      this.pollTimer.unref();
    });
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.expiryTimers.forEach((t) => clearTimeout(t));
  }

  // ── Connexion ──

  async handleConnection(socket: Socket) {
    try {
      if (!allowedOrigin(socket.handshake.headers.origin)) throw new Error();
      const auth = socket.handshake.auth as { token?: unknown } | undefined;
      const token = typeof auth?.token === 'string' ? auth.token : null;
      if (!token) throw new Error();
      const payload = await this.jwt.verifyAsync<
        AccessTokenPayload & { exp?: number }
      >(token, { secret: process.env.SECRET_KEY, algorithms: ['HS256'] });
      const session = await this.sessions.isActive(payload);
      if (!session || !payload.exp) throw new Error();
      const userId = payload.userId;
      if (
        this.realtime.socketsOf(userChannel(userId)).length >=
        MAX_SOCKETS_PER_USER
      )
        throw new Error();
      const data: ChatSocketData = {
        userId,
        role: payload.role,
        expiresAt: payload.exp * 1000,
        rooms: new Map(),
      };
      socket.data = data;
      const delay = data.expiresAt - Date.now();
      if (delay <= 0) throw new Error();
      const timer = setTimeout(
        () => this.realtime.kick(socket, 'auth:expired'),
        // setTimeout borné à ~24,8 jours
        Math.min(delay, 2_000_000_000),
      );
      timer.unref();
      this.expiryTimers.set(socket.id, timer);
      await socket.join(userChannel(userId));
      const pref = await this.prisma.chat_preference.findUnique({
        where: { user_id: userId },
        select: { hide_presence: true },
      });
      this.presence.connect(userId, socket.id, !!pref?.hide_presence);
      socket.emit('ready', { userId });
    } catch {
      socket.emit('auth:expired');
      socket.disconnect(true);
    }
  }

  handleDisconnect(socket: Socket) {
    const timer = this.expiryTimers.get(socket.id);
    if (timer) clearTimeout(timer);
    this.expiryTimers.delete(socket.id);
    const d = socket.data as ChatSocketData | undefined;
    if (!d?.userId) return;
    this.presence.disconnect(d.userId, socket.id);
    this.publishPresence(d.userId);
  }

  private dataOf(socket: Socket): ChatSocketData | null {
    const d = socket.data as ChatSocketData | undefined;
    if (!d?.userId) return null;
    if (Date.now() >= d.expiresAt) {
      this.realtime.kick(socket, 'auth:expired');
      return null;
    }
    return d;
  }

  // ── Abonnements ──

  @SubscribeMessage('room:subscribe')
  async subscribe(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { roomId?: unknown },
  ): Promise<Ack> {
    const d = this.dataOf(socket);
    if (!d) return { ok: false, code: 'UNAUTHENTICATED' };
    const roomId = Number(body?.roomId);
    if (!Number.isInteger(roomId) || roomId <= 0)
      return { ok: false, code: 'INVALID_ROOM' };
    if (!d.rooms.has(roomId) && d.rooms.size >= MAX_ROOMS_PER_SOCKET)
      return { ok: false, code: 'TOO_MANY_ROOMS' };
    try {
      // Droits revérifiés en base : jamais l'identifiant de compte du client
      const c = await this.access.forRoom(roomId, d.userId);
      if (!c.access.permissions.read)
        return { ok: false, code: 'CHAT_EXPIRED' };
      d.rooms.set(roomId, c.eventId);
      await socket.join(roomChannel(roomId));
      this.publishPresence(d.userId);
      return { ok: true, state: c.timeline.state };
    } catch {
      return { ok: false, code: 'CHAT_ROOM_NOT_FOUND' };
    }
  }

  @SubscribeMessage('room:unsubscribe')
  async unsubscribe(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { roomId?: unknown },
  ): Promise<Ack> {
    const d = this.dataOf(socket);
    const roomId = Number(body?.roomId);
    if (!d || !Number.isInteger(roomId)) return { ok: false, code: 'INVALID' };
    d.rooms.delete(roomId);
    await socket.leave(roomChannel(roomId));
    return { ok: true };
  }

  // ── Signaux éphémères (jamais persistés) ──

  @SubscribeMessage('typing')
  async typing(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { roomId?: unknown },
  ) {
    const d = this.dataOf(socket);
    const roomId = Number(body?.roomId);
    if (!d || !d.rooms.has(roomId)) return;
    this.presence.touch(d.userId);
    const key = `${d.userId}:${roomId}`;
    const until = this.typingRights.get(key) ?? 0;
    if (until < Date.now()) {
      try {
        const c = await this.access.forRoom(roomId, d.userId);
        if (!c.access.permissions.write) return;
        this.typingRights.set(key, Date.now() + TYPING_RIGHT_CACHE_MS);
        if (this.typingRights.size > 5_000) this.typingRights.clear();
      } catch {
        this.realtime.revokeRoom(socket, roomId);
        return;
      }
    }
    const name = await this.displayName(d.userId);
    // Autres participants abonnés seulement ; signal ignoré au-delà de TYPING_TTL_MS
    socket.to(roomChannel(roomId)).emit('typing', {
      roomId,
      userId: d.userId,
      name,
      ttlMs: TYPING_TTL_MS,
    });
  }

  @SubscribeMessage('activity')
  activity(@ConnectedSocket() socket: Socket) {
    const d = this.dataOf(socket);
    if (!d) return;
    this.presence.touch(d.userId);
    this.publishPresence(d.userId);
  }

  private async displayName(userId: number) {
    const cached = this.identities.get(userId);
    if (cached) return cached;
    const p = await this.prisma.profil.findFirst({
      where: { user_id: userId },
      select: { first_name: true, last_name: true },
    });
    const name = [
      p?.first_name ?? 'Participant',
      p?.last_name ? `${p.last_name.trim().charAt(0)}.` : '',
    ]
      .join(' ')
      .trim();
    if (this.identities.size > 5_000) this.identities.clear();
    this.identities.set(userId, name);
    return name;
  }

  /** Présence publiée aux salons abonnés par ce compte, seulement si elle change. */
  private publishPresence(userId: number) {
    const status = this.presence.status(userId);
    if (this.lastStatus.get(userId) === status) return;
    this.lastStatus.set(userId, status);
    if (status === 'offline') this.lastStatus.delete(userId);
    const rooms = new Set<number>();
    for (const s of this.realtime.socketsOf(userChannel(userId)))
      (s.data as ChatSocketData).rooms.forEach((_e, r) => rooms.add(r));
    for (const r of rooms)
      this.server
        .to(roomChannel(r))
        .emit('presence', { roomId: r, userId, status });
  }

  /** Changement de l'option de confidentialité : appliqué immédiatement. */
  presenceHiddenChanged(userId: number, hidden: boolean) {
    this.presence.setHidden(userId, hidden);
    this.publishPresence(userId);
  }

  // ── Revérifications périodiques ──

  private async sweep() {
    try {
      const sockets = this.realtime.allSockets();
      const revoked = await this.realtime.revokedUsers(sockets);
      const byUser = new Map<number, Socket[]>();
      for (const s of sockets) {
        const d = s.data as ChatSocketData;
        if (!d?.userId) continue;
        if (revoked.has(d.userId) || Date.now() >= d.expiresAt) {
          this.realtime.kick(
            s,
            revoked.has(d.userId) ? 'auth:revoked' : 'auth:expired',
          );
          continue;
        }
        const list = byUser.get(d.userId) ?? [];
        list.push(s);
        byUser.set(d.userId, list);
      }
      for (const [userId, list] of byUser) {
        const eventIds = [
          ...new Set(
            list.flatMap((s) => [...(s.data as ChatSocketData).rooms.values()]),
          ),
        ];
        if (eventIds.length) {
          const contexts = await this.access.contextsFor(userId, eventIds);
          for (const s of list)
            for (const [roomId, eventId] of (s.data as ChatSocketData).rooms)
              if (!contexts.get(eventId)?.access.permissions.read)
                this.realtime.revokeRoom(s, roomId);
        }
        // Passage en « absent » après 5 min sans activité
        this.publishPresence(userId);
      }
    } catch {
      this.logger.warn('Revérification des connexions interrompue');
    }
  }

  private async initNotificationCursor() {
    try {
      const last = await this.prisma.notification.findFirst({
        orderBy: { id: 'desc' },
        select: { id: true },
      });
      this.lastNotificationId = last?.id ?? 0;
    } catch {
      this.lastNotificationId = 0;
    }
  }

  /** Nouvelles notifications VALIDÉES (lecture après commit) : signal à leurs destinataires. */
  private async pollNotifications() {
    if (this.realtime.allSockets().length === 0) {
      await this.initNotificationCursor();
      return;
    }
    try {
      const rows = await this.prisma.notification.findMany({
        where: { id: { gt: this.lastNotificationId } },
        orderBy: { id: 'asc' },
        take: 2_000,
        select: { id: true, user_id: true },
      });
      if (rows.length === 0) return;
      this.lastNotificationId = rows[rows.length - 1].id;
      this.realtime.toUsers(
        rows.map((r) => r.user_id),
        'notifications:changed',
        {},
      );
    } catch {
      this.logger.warn('Signal des notifications interrompu');
    }
  }
}
