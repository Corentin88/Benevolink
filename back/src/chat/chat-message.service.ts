import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import type {
  chat_mention_source,
  chat_role,
} from 'prisma/generated/prisma/enums';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { NotificationInput, notify } from 'src/notification/notify';
import { conflict } from 'src/schedule/schedule.service';
import {
  ChatAccessService,
  ChatRoomContext,
  RoomMembers,
} from './chat-access.service';
import {
  CHAT_LIMITS,
  ChatRuleError,
  EMPTY_MENTIONS,
  MentionTargets,
  SlidingWindowLimiter,
  canDelete,
  canEdit,
  editableUntil,
  excerpt,
  isGone,
  isReaction,
  mentionRecipients,
  normalizeText,
  sanitizeMentions,
} from './chat-message-rules';
import { TEAM_ROLES } from './chat-rules';
import { outranks } from './chat-moderation-rules';
import { ChatRealtimeService } from './chat-realtime.service';
import { ChatService, PublicIdentity } from './chat.service';
import { unreadByRoom } from './chat-unread';
import { attachmentsByMessage } from './chat-attachment-view';
import { chatQuotas } from './chat-attachment-rules';
import { FileStorageService } from 'src/antivirus/file-storage.service';

type Tx = Prisma.TransactionClient;

/** Écritures sérialisées par salon : attente de connexion et durée bornées mais tolérantes */
const RC = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 20_000,
};

const MESSAGE_SELECT = {
  id: true,
  room_id: true,
  author_id: true,
  author_role: true,
  kind: true,
  title: true,
  body: true,
  client_id: true,
  reply_to_id: true,
  mentions: true,
  requires_ack: true,
  attachment_count: true,
  version: true,
  created_at: true,
  edited_at: true,
  deleted_at: true,
  removed_at: true,
  reply_to: {
    select: {
      id: true,
      author_id: true,
      body: true,
      kind: true,
      title: true,
      deleted_at: true,
      removed_at: true,
    },
  },
  reactions: { select: { emoji: true, user_id: true } },
  pin: { select: { pinned_at: true } },
  _count: { select: { acks: true } },
} as const;

type MessageRow = Prisma.chat_messageGetPayload<{
  select: typeof MESSAGE_SELECT;
}>;

export interface SendInput {
  clientId: string;
  body: string;
  replyToId?: number;
  mentions?: unknown;
  title?: string;
  requiresAck?: boolean;
  /** Lot 7g : fichiers déjà téléversés (quarantaine ou disponibles) par l'auteur, dans ce salon */
  attachmentIds?: number[];
}

const notFound = () =>
  new NotFoundException({
    statusCode: 404,
    message: 'Message introuvable',
    code: 'CHAT_MESSAGE_NOT_FOUND',
  });
const forbidden = (message: string, code: string) =>
  new ForbiddenException({ statusCode: 403, message, code });
const bad = (e: ChatRuleError) =>
  new BadRequestException({
    statusCode: 400,
    message: e.message,
    code: e.code,
  });

/** Mentions stockées (JSON) relues sans confiance. */
function storedMentions(raw: unknown): MentionTargets {
  try {
    return sanitizeMentions(raw);
  } catch {
    return EMPTY_MENTIONS;
  }
}

const linkOf = (roomId: number, messageId?: number) =>
  messageId
    ? `/mes-conversations/${roomId}?message=${messageId}`
    : `/mes-conversations/${roomId}`;

/**
 * Messages du chat (lots 7b, 7d, 7e, 7f) : écriture métier par REST sous transaction, diffusion
 * temps réel après validation, notifications écrites dans la même transaction (lot 5).
 * Chaque action recalcule les droits (`ChatAccessService`) ; aucun identifiant de compte fourni
 * par le client n'est cru (auteur = session, mentions = participants autorisés recalculés).
 */
@Injectable()
export class ChatMessageService {
  private readonly sendLimiter = new SlidingWindowLimiter([
    { max: CHAT_LIMITS.burst, ms: CHAT_LIMITS.burstMs },
    { max: CHAT_LIMITS.sustained, ms: CHAT_LIMITS.sustainedMs },
  ]);
  private readonly reactionLimiter = new SlidingWindowLimiter([
    { max: CHAT_LIMITS.reactionsPerMinute, ms: 60_000 },
  ]);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly chat: ChatService,
    private readonly realtime: ChatRealtimeService,
    private readonly storage: FileStorageService,
  ) {}

  // ── Lecture ──

  /**
   * Historique paginé : derniers messages (défaut), plus anciens (`before`), plus récents
   * (`after`, rattrapage après coupure) ou autour d'un message (`around`, accès direct).
   */
  async list(
    roomId: number,
    user: AuthUser,
    q: { before?: number; after?: number; around?: number; limit?: number },
  ) {
    const c = await this.readable(roomId, user);
    const limit = Math.min(
      Math.max(q.limit ?? CHAT_LIMITS.pageDefault, 1),
      CHAT_LIMITS.pageMax,
    );
    const where = { room_id: roomId };
    let rows: MessageRow[];
    let hasMoreBefore = false;
    let hasMoreAfter = false;
    if (q.after !== undefined) {
      const found = await this.prisma.chat_message.findMany({
        where: { ...where, id: { gt: q.after } },
        orderBy: { id: 'asc' },
        take: limit + 1,
        select: MESSAGE_SELECT,
      });
      hasMoreAfter = found.length > limit;
      rows = found.slice(0, limit);
      hasMoreBefore = true;
    } else if (q.around !== undefined) {
      const half = Math.floor(limit / 2);
      const [older, newer] = await Promise.all([
        this.prisma.chat_message.findMany({
          where: { ...where, id: { lte: q.around } },
          orderBy: { id: 'desc' },
          take: half + 1,
          select: MESSAGE_SELECT,
        }),
        this.prisma.chat_message.findMany({
          where: { ...where, id: { gt: q.around } },
          orderBy: { id: 'asc' },
          take: limit - half + 1,
          select: MESSAGE_SELECT,
        }),
      ]);
      hasMoreBefore = older.length > half;
      hasMoreAfter = newer.length > limit - half;
      rows = [
        ...older.slice(0, half).reverse(),
        ...newer.slice(0, limit - half),
      ];
    } else {
      const found = await this.prisma.chat_message.findMany({
        where: {
          ...where,
          ...(q.before !== undefined ? { id: { lt: q.before } } : {}),
        },
        orderBy: { id: 'desc' },
        take: limit + 1,
        select: MESSAGE_SELECT,
      });
      hasMoreBefore = found.length > limit;
      rows = found.slice(0, limit).reverse();
      hasMoreAfter = q.before !== undefined;
    }
    const state = await this.prisma.chat_member_state.findUnique({
      where: { room_id_user_id: { room_id: roomId, user_id: user.userId } },
      select: { last_read_message_id: true, muted: true },
    });
    return {
      items: await this.views(rows, c, user.userId),
      hasMoreBefore,
      hasMoreAfter,
      lastReadMessageId: state?.last_read_message_id ?? 0,
    };
  }

  /** Recherche dans la conversation (messages présents seulement), plus récents d'abord. */
  async search(
    roomId: number,
    user: AuthUser,
    q: { q: string; before?: number; limit?: number },
  ) {
    const c = await this.readable(roomId, user);
    const term = (q.q ?? '').trim();
    if ([...term].length < 2)
      throw new BadRequestException({
        statusCode: 400,
        message: 'Deux caractères au moins.',
        code: 'CHAT_SEARCH_TOO_SHORT',
      });
    const limit = Math.min(Math.max(q.limit ?? 20, 1), 50);
    const rows = await this.prisma.chat_message.findMany({
      where: {
        room_id: roomId,
        deleted_at: null,
        removed_at: null,
        ...(q.before !== undefined ? { id: { lt: q.before } } : {}),
        OR: [
          { body: { contains: term.slice(0, 100) } },
          { title: { contains: term.slice(0, 100) } },
        ],
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: MESSAGE_SELECT,
    });
    const page = rows.slice(0, limit);
    return {
      items: await this.views(page, c, user.userId),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }

  /** Messages précis (actualisation après un signal temps réel). */
  async byIds(roomId: number, user: AuthUser, ids: number[]) {
    const c = await this.readable(roomId, user);
    const wanted = [...new Set(ids)].filter(Number.isInteger).slice(0, 50);
    const rows = wanted.length
      ? await this.prisma.chat_message.findMany({
          where: { room_id: roomId, id: { in: wanted } },
          orderBy: { id: 'asc' },
          select: MESSAGE_SELECT,
        })
      : [];
    return { items: await this.views(rows, c, user.userId) };
  }

  async pins(roomId: number, user: AuthUser) {
    const c = await this.readable(roomId, user);
    const rows = await this.prisma.chat_message.findMany({
      where: { room_id: roomId, pin: { isNot: null } },
      orderBy: { pin: { pinned_at: 'desc' } },
      select: MESSAGE_SELECT,
    });
    return { items: await this.views(rows, c, user.userId) };
  }

  async announcements(
    roomId: number,
    user: AuthUser,
    q: { before?: number; limit?: number },
  ) {
    const c = await this.readable(roomId, user);
    const limit = Math.min(Math.max(q.limit ?? 20, 1), 50);
    const rows = await this.prisma.chat_message.findMany({
      where: {
        room_id: roomId,
        kind: 'announcement',
        ...(q.before !== undefined ? { id: { lt: q.before } } : {}),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: MESSAGE_SELECT,
    });
    const page = rows.slice(0, limit);
    return {
      items: await this.views(page, c, user.userId),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }

  /** Suivi individuel des confirmations d'une annonce : équipe habilitée seulement. */
  async acks(messageId: number, user: AuthUser) {
    const { message, context } = await this.messageContext(messageId, user);
    if (!context.access.role || !TEAM_ROLES.includes(context.access.role))
      throw forbidden(
        "Suivi réservé à l'équipe organisatrice.",
        'EVENT_TEAM_ONLY',
      );
    if (message.kind !== 'announcement' || isGone(this.state(message)))
      throw notFound();
    const [members, acks] = await Promise.all([
      this.access.roomMembers(context.eventId),
      this.prisma.chat_announcement_ack.findMany({
        where: { message_id: messageId },
        select: { user_id: true, acked_at: true },
      }),
    ]);
    const acked = new Map(acks.map((a) => [a.user_id, a.acked_at]));
    const ids = [...(members?.roles.keys() ?? [])].filter(
      (id) => id !== message.author_id,
    );
    const identities = await this.chat.identities(ids);
    return {
      messageId,
      total: identities.length,
      acknowledged: identities.filter((i) => acked.has(i.userId)).length,
      participants: identities
        .map((i) => ({
          ...i,
          role: members!.roles.get(i.userId)!,
          ackedAt: acked.get(i.userId) ?? null,
        }))
        .sort(
          (a, b) =>
            Number(!!b.ackedAt) - Number(!!a.ackedAt) ||
            (a.firstName ?? '').localeCompare(b.firstName ?? '', 'fr'),
        ),
    };
  }

  // ── Écriture ──

  async send(roomId: number, user: AuthUser, input: SendInput) {
    return this.create(roomId, user, input, 'message');
  }

  async announce(roomId: number, user: AuthUser, input: SendInput) {
    return this.create(roomId, user, input, 'announcement');
  }

  private async create(
    roomId: number,
    user: AuthUser,
    input: SendInput,
    kind: 'message' | 'announcement',
  ) {
    const clientId = this.clientId(input.clientId);
    // Renvoi (coupure réseau, double clic) : message déjà enregistré, rien de plus
    const existing = await this.prisma.chat_message.findUnique({
      where: {
        room_id_author_id_client_id: {
          room_id: roomId,
          author_id: user.userId,
          client_id: clientId,
        },
      },
      select: { id: true },
    });
    if (existing) return this.single(existing.id, user);

    let body: string;
    let title: string | null = null;
    let targets: MentionTargets;
    const attachmentIds = [...new Set(input.attachmentIds ?? [])].filter(
      (id) => Number.isInteger(id) && id > 0,
    );
    try {
      // Lot 7g : message réduit à des pièces jointes = texte facultatif
      body =
        attachmentIds.length && !(input.body ?? '').trim()
          ? ''
          : normalizeText(input.body, CHAT_LIMITS.bodyMax);
      if (kind === 'announcement')
        title = normalizeText(input.title, CHAT_LIMITS.titleMax);
      targets = sanitizeMentions(input.mentions);
    } catch (e) {
      if (e instanceof ChatRuleError) throw bad(e);
      throw e;
    }
    if (!this.sendLimiter.take(`${user.userId}:${roomId}`))
      throw new HttpException(
        {
          statusCode: 429,
          message: 'Trop de messages en peu de temps. Patientez un instant.',
          code: 'CHAT_RATE_LIMITED',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );

    let created: { id: number; eventId: number; notified: number[] };
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const c = await this.lockRoom(tx, roomId, user);
        if (!c.access.permissions.write)
          throw forbidden(
            'Cette conversation est en lecture seule.',
            'CHAT_READ_ONLY',
          );
        if (kind === 'announcement' && !c.access.permissions.announce)
          throw forbidden(
            "Seule l'équipe organisatrice publie des annonces.",
            'CHAT_ANNOUNCE_FORBIDDEN',
          );
        const members = (await this.access.roomMembers(c.eventId, tx))!;
        let replyAuthor: number | null = null;
        if (input.replyToId !== undefined) {
          const parent = await tx.chat_message.findFirst({
            where: { id: input.replyToId, room_id: roomId },
            select: { author_id: true, deleted_at: true, removed_at: true },
          });
          if (!parent || parent.deleted_at || parent.removed_at)
            throw new BadRequestException({
              statusCode: 400,
              message: "Le message auquel vous répondez n'est plus disponible.",
              code: 'CHAT_REPLY_UNAVAILABLE',
            });
          replyAuthor = parent.author_id;
        }
        const recipients = this.recipients(c, members, targets, user.userId);
        const message = await tx.chat_message.create({
          data: {
            room_id: roomId,
            author_id: user.userId,
            author_role: c.access.role as chat_role,
            kind,
            title,
            body,
            client_id: clientId,
            reply_to_id: input.replyToId ?? null,
            mentions: this.storedTargets(targets),
            requires_ack: kind === 'announcement' && input.requiresAck === true,
          },
          select: { id: true, created_at: true },
        });
        if (attachmentIds.length)
          await this.linkAttachments(
            tx,
            c,
            roomId,
            user.userId,
            message.id,
            attachmentIds,
          );
        await tx.chat_room.update({
          where: { id: roomId },
          data: {
            last_message_id: message.id,
            last_message_at: message.created_at,
          },
        });
        // Ses propres messages : jamais non lus (lecture avancée jusqu'à son message)
        await this.advanceRead(tx, roomId, user.userId, message.id);
        const notified = await this.notifyNew(tx, {
          context: c,
          members,
          messageId: message.id,
          authorId: user.userId,
          authorRole: c.access.role as chat_role,
          kind,
          recipients,
          replyAuthor,
        });
        return { id: message.id, eventId: c.eventId, notified };
      }, RC);
    } catch (e) {
      // Envoi concurrent du même identifiant client : le premier gagne
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        const again = await this.prisma.chat_message.findUnique({
          where: {
            room_id_author_id_client_id: {
              room_id: roomId,
              author_id: user.userId,
              client_id: clientId,
            },
          },
          select: { id: true },
        });
        if (again) return this.single(again.id, user);
      }
      throw e;
    }
    const view = await this.publicView(created.id);
    await this.realtime.toRoom(created.eventId, roomId, 'message:new', view);
    this.realtime.toUser(user.userId, 'unread:changed', { roomId, unread: 0 });
    return this.single(created.id, user);
  }

  async edit(
    messageId: number,
    user: AuthUser,
    input: {
      body: string;
      title?: string;
      mentions?: unknown;
      version?: number;
    },
  ) {
    let body: string;
    let title: string | undefined;
    let targets: MentionTargets;
    try {
      body = normalizeText(input.body, CHAT_LIMITS.bodyMax);
      if (input.title !== undefined)
        title = normalizeText(input.title, CHAT_LIMITS.titleMax);
      targets = sanitizeMentions(input.mentions);
    } catch (e) {
      if (e instanceof ChatRuleError) throw bad(e);
      throw e;
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const { message, context: c } = await this.lockMessage(
        tx,
        messageId,
        user,
      );
      const now = new Date();
      if (
        !canEdit(
          this.state(message),
          user.userId,
          c.access.permissions.write,
          now,
        )
      )
        throw forbidden(
          message.author_id !== user.userId
            ? "Seul l'auteur peut modifier son message."
            : 'Ce message ne peut plus être modifié (30 minutes après l’envoi).',
          'CHAT_EDIT_FORBIDDEN',
        );
      if (input.version !== undefined && input.version !== message.version)
        throw conflict(
          'Ce message a été modifié entre-temps.',
          'CHAT_MESSAGE_STALE',
        );
      const members = (await this.access.roomMembers(c.eventId, tx))!;
      const recipients = this.recipients(c, members, targets, user.userId);
      await tx.chat_message_revision.create({
        data: {
          message_id: messageId,
          title: message.title,
          body: message.body ?? '',
        },
      });
      await tx.chat_message.update({
        where: { id: messageId },
        data: {
          body,
          ...(message.kind === 'announcement' && title !== undefined
            ? { title }
            : {}),
          mentions: this.storedTargets(targets),
          edited_at: now,
          version: { increment: 1 },
        },
      });
      // Nouvelle mention : notifiée seulement si ce destinataire ne l'a jamais été pour ce message
      const already = new Set(
        (
          await tx.chat_mention.findMany({
            where: { message_id: messageId },
            select: { user_id: true },
          })
        ).map((m) => m.user_id),
      );
      const fresh = new Map([...recipients].filter(([id]) => !already.has(id)));
      await this.notifyMentions(tx, c, messageId, message.author_role, fresh);
      return { eventId: c.eventId, roomId: message.room_id };
    }, RC);
    await this.broadcastUpdate(result.eventId, result.roomId, messageId);
    return this.single(messageId, user);
  }

  /** Suppression volontaire : emplacement conservé, contenu, épinglage et accès invalidés. */
  async remove(messageId: number, user: AuthUser) {
    const result = await this.prisma.$transaction(async (tx) => {
      const { message, context: c } = await this.lockMessage(
        tx,
        messageId,
        user,
      );
      if (
        !canDelete(this.state(message), user.userId, c.access.permissions.write)
      )
        throw forbidden(
          message.author_id !== user.userId
            ? "Seul l'auteur peut supprimer son message."
            : 'Ce message ne peut plus être supprimé.',
          'CHAT_DELETE_FORBIDDEN',
        );
      await tx.chat_message.update({
        where: { id: messageId },
        data: {
          body: null,
          title: null,
          mentions: Prisma.DbNull,
          deleted_at: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.chat_pin.deleteMany({ where: { message_id: messageId } });
      await tx.chat_reaction.deleteMany({ where: { message_id: messageId } });
      // Lot 7g : pièces jointes supprimées avec le message (base puis disque)
      const files = await tx.chat_attachment.findMany({
        where: {
          message_id: messageId,
          status: { in: ['reserved', 'quarantined', 'available'] },
        },
        select: { id: true, storage_key: true },
      });
      if (files.length)
        await tx.chat_attachment.updateMany({
          where: { id: { in: files.map((f) => f.id) } },
          data: { status: 'deleted', deleted_at: new Date() },
        });
      return { eventId: c.eventId, roomId: message.room_id, files };
    }, RC);
    for (const f of result.files)
      await this.storage.removeEverywhere(f.storage_key).catch(() => undefined);
    await this.broadcastUpdate(result.eventId, result.roomId, messageId);
    return this.single(messageId, user);
  }

  /**
   * Lot 7g : pièces jointes d'un nouveau message — déposées par l'auteur dans CE salon, pas encore
   * jointes, en quarantaine ou disponibles ; nombre borné par le rôle (5 équipe, 2 bénévoles).
   */
  private async linkAttachments(
    tx: Tx,
    c: ChatRoomContext,
    roomId: number,
    userId: number,
    messageId: number,
    ids: number[],
  ) {
    const q = chatQuotas();
    const max =
      c.access.role && c.access.role !== 'volunteer'
        ? q.team.filesPerMessage
        : q.volunteer.filesPerMessage;
    if (ids.length > max)
      throw new BadRequestException({
        statusCode: 400,
        message: `${max} fichiers au plus par message.`,
        code: 'CHAT_TOO_MANY_ATTACHMENTS',
      });
    const { count } = await tx.chat_attachment.updateMany({
      where: {
        id: { in: ids },
        room_id: roomId,
        uploader_id: userId,
        message_id: null,
        status: { in: ['quarantined', 'available'] },
      },
      data: { message_id: messageId },
    });
    if (count !== ids.length)
      throw new BadRequestException({
        statusCode: 400,
        message:
          'Un fichier joint n’est plus disponible : retirez-le puis réessayez.',
        code: 'CHAT_ATTACHMENT_INVALID',
      });
    await tx.chat_message.update({
      where: { id: messageId },
      data: { attachment_count: count },
    });
  }

  /** Diffusion d'un message modifié (pièce jointe analysée, supprimée) : droits revérifiés. */
  async broadcastMessage(messageId: number) {
    const row = await this.prisma.chat_message.findUnique({
      where: { id: messageId },
      select: { room_id: true, room: { select: { event_id: true } } },
    });
    if (row)
      await this.broadcastUpdate(row.room.event_id, row.room_id, messageId);
  }

  /** Réaction (sans notification) : ajout ou retrait idempotent. */
  async react(
    messageId: number,
    user: AuthUser,
    input: { emoji: string; active: boolean },
  ) {
    if (!isReaction(input.emoji))
      throw new BadRequestException({
        statusCode: 400,
        message: 'Réaction non disponible.',
        code: 'CHAT_REACTION_INVALID',
      });
    if (!this.reactionLimiter.take(String(user.userId)))
      throw new HttpException(
        {
          statusCode: 429,
          message: 'Trop de réactions en peu de temps.',
          code: 'CHAT_RATE_LIMITED',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const { message, context: c } = await this.messageContext(messageId, user);
    if (!c.access.permissions.write)
      throw forbidden(
        'Cette conversation est en lecture seule.',
        'CHAT_READ_ONLY',
      );
    if (isGone(this.state(message))) throw notFound();
    const key = {
      message_id: messageId,
      user_id: user.userId,
      emoji: input.emoji,
    };
    if (input.active)
      await this.prisma.chat_reaction.createMany({
        data: [key],
        skipDuplicates: true,
      });
    else await this.prisma.chat_reaction.deleteMany({ where: key });
    await this.broadcastUpdate(c.eventId, message.room_id, messageId);
    return this.single(messageId, user);
  }

  /** Épinglage (équipe habilitée) : 10 au plus, notification au PREMIER épinglage seulement. */
  async pin(messageId: number, user: AuthUser) {
    const result = await this.prisma.$transaction(async (tx) => {
      const head = await tx.chat_message.findUnique({
        where: { id: messageId },
        select: { room_id: true },
      });
      if (!head) throw notFound();
      // Verrou du salon (limite de 10 sous concurrence), puis du message
      const c = await this.lockRoom(tx, head.room_id, user);
      const { message } = await this.lockMessage(tx, messageId, user, c);
      if (!c.access.permissions.pin)
        throw forbidden(
          "Seule l'équipe organisatrice épingle des messages.",
          'CHAT_PIN_FORBIDDEN',
        );
      if (isGone(this.state(message))) throw notFound();
      const pinned = await tx.chat_pin.findUnique({
        where: { message_id: messageId },
        select: { message_id: true },
      });
      if (pinned) return { eventId: c.eventId, roomId: head.room_id };
      const count = await tx.chat_pin.count({
        where: { room_id: head.room_id },
      });
      if (count >= CHAT_LIMITS.pinMax)
        throw conflict(
          `${CHAT_LIMITS.pinMax} messages épinglés au maximum : désépinglez-en un d'abord.`,
          'CHAT_PIN_LIMIT',
        );
      await tx.chat_pin.create({
        data: {
          message_id: messageId,
          room_id: head.room_id,
          pinned_by_id: user.userId,
        },
      });
      const first = !(
        await tx.chat_message.findUniqueOrThrow({
          where: { id: messageId },
          select: { first_pinned_at: true },
        })
      ).first_pinned_at;
      if (first) {
        await tx.chat_message.update({
          where: { id: messageId },
          data: { first_pinned_at: new Date() },
        });
        const members = (await this.access.roomMembers(c.eventId, tx))!;
        await notify(
          tx,
          [...members.roles.keys()].map(
            (userId): NotificationInput => ({
              userId,
              kind: 'chat_pinned',
              title: 'Message épinglé',
              body: `Un message a été épinglé dans la conversation « ${this.eventLabel(c)} ».`,
              link: linkOf(head.room_id, messageId),
              resourceType: 'chat_message',
              resourceId: messageId,
              eventId: c.eventId,
              dedupeKey: `chat-pin:${messageId}`,
              email: true,
            }),
          ),
          user.userId,
        );
      }
      return { eventId: c.eventId, roomId: head.room_id };
    }, RC);
    await this.broadcastUpdate(result.eventId, result.roomId, messageId);
    return this.single(messageId, user);
  }

  async unpin(messageId: number, user: AuthUser) {
    const { message, context: c } = await this.messageContext(messageId, user);
    if (!c.access.permissions.pin)
      throw forbidden(
        "Seule l'équipe organisatrice désépingle des messages.",
        'CHAT_PIN_FORBIDDEN',
      );
    await this.prisma.chat_pin.deleteMany({ where: { message_id: messageId } });
    await this.broadcastUpdate(c.eventId, message.room_id, messageId);
    return this.single(messageId, user);
  }

  /** Confirmation de lecture d'une annonce (lecture seule comprise), sans effet sur le karma. */
  async ack(messageId: number, user: AuthUser) {
    const { message } = await this.messageContext(messageId, user);
    if (message.kind !== 'announcement' || !message.requires_ack)
      throw new BadRequestException({
        statusCode: 400,
        message: 'Cette annonce ne demande pas de confirmation.',
        code: 'CHAT_ACK_NOT_REQUIRED',
      });
    if (isGone(this.state(message))) throw notFound();
    await this.prisma.chat_announcement_ack.createMany({
      data: [{ message_id: messageId, user_id: user.userId }],
      skipDuplicates: true,
    });
    return this.single(messageId, user);
  }

  // ── Lecture, silencieux, non-lus (7d) ──

  /** Lecture effective jusqu'à `messageId` (monotone, jamais au-delà du dernier message). */
  async markRead(roomId: number, user: AuthUser, messageId?: number) {
    const c = await this.readable(roomId, user);
    const room = await this.prisma.chat_room.findUniqueOrThrow({
      where: { id: roomId },
      select: { last_message_id: true },
    });
    const last = room.last_message_id ?? 0;
    const upTo = Math.min(messageId ?? last, last);
    await this.advanceRead(this.prisma, roomId, user.userId, upTo);
    if (upTo >= last)
      // Tout lu : notifications « nouveaux messages » de ce salon lues aussi
      await this.prisma.notification.updateMany({
        where: {
          user_id: user.userId,
          kind: 'chat_messages',
          resource_type: 'chat_room',
          resource_id: roomId,
          read_at: null,
        },
        data: { read_at: new Date() },
      });
    const unread =
      (await unreadByRoom(this.prisma, user.userId, [roomId])).get(roomId) ?? 0;
    // Autres onglets et appareils du compte
    this.realtime.toUser(user.userId, 'unread:changed', { roomId, unread });
    void c;
    return { roomId, unread };
  }

  async setMuted(roomId: number, user: AuthUser, muted: boolean) {
    await this.readable(roomId, user);
    await this.prisma.chat_member_state.upsert({
      where: { room_id_user_id: { room_id: roomId, user_id: user.userId } },
      create: { room_id: roomId, user_id: user.userId, muted },
      update: { muted },
    });
    this.realtime.toUser(user.userId, 'room:settings', { roomId, muted });
    return { roomId, muted };
  }

  // ── Outils ──

  private clientId(raw: unknown) {
    if (typeof raw !== 'string' || !/^[A-Za-z0-9-]{8,36}$/.test(raw))
      throw new BadRequestException({
        statusCode: 400,
        message: 'Identifiant d’envoi invalide.',
        code: 'CHAT_CLIENT_ID_INVALID',
      });
    return raw;
  }

  private storedTargets(t: MentionTargets) {
    return t.users.length || t.tasks.length || t.all
      ? (t as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull;
  }

  private recipients(
    c: ChatRoomContext,
    members: RoomMembers,
    targets: MentionTargets,
    authorId: number,
  ) {
    try {
      return mentionRecipients({
        authorId,
        members: members.roles,
        targets,
        taskAssignees: members.activeAssignees,
        canMentionGroups: c.access.permissions.mentionGroups,
      });
    } catch (e) {
      if (e instanceof ChatRuleError)
        throw e.code === 'CHAT_MENTION_FORBIDDEN'
          ? forbidden(e.message, e.code)
          : bad(e);
      throw e;
    }
  }

  private state(m: {
    author_id: number | null;
    created_at: Date;
    deleted_at: Date | null;
    removed_at: Date | null;
  }) {
    return {
      authorId: m.author_id,
      createdAt: m.created_at,
      deletedAt: m.deleted_at,
      removedAt: m.removed_at,
    };
  }

  private eventLabel(c: { event: { name: string | null } }) {
    return (c.event.name ?? 'Événement').slice(0, 80);
  }

  private async readable(roomId: number, user: AuthUser) {
    const c = await this.access.forRoom(roomId, user.userId);
    if (!c.access.permissions.read)
      throw forbidden('Cette conversation a expiré.', 'CHAT_EXPIRED');
    return c;
  }

  private async lockRoom(tx: Tx, roomId: number, user: AuthUser) {
    const rows = await tx.$queryRaw<{ event_id: number }[]>`
      SELECT event_id FROM chat_room WHERE id = ${roomId} FOR UPDATE`;
    if (rows.length === 0)
      throw new NotFoundException({
        statusCode: 404,
        message: 'Salon introuvable',
        code: 'CHAT_ROOM_NOT_FOUND',
      });
    const c = await this.access.forEvent(rows[0].event_id, user.userId, tx);
    if (!c.access.permissions.read)
      throw forbidden('Cette conversation a expiré.', 'CHAT_EXPIRED');
    return c;
  }

  private async lockMessage(
    tx: Tx,
    messageId: number,
    user: AuthUser,
    context?: ChatRoomContext,
  ) {
    const locked = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM chat_message WHERE id = ${messageId} FOR UPDATE`;
    if (locked.length === 0) throw notFound();
    const message = await tx.chat_message.findUniqueOrThrow({
      where: { id: messageId },
      select: {
        id: true,
        room_id: true,
        author_id: true,
        author_role: true,
        kind: true,
        title: true,
        body: true,
        version: true,
        created_at: true,
        deleted_at: true,
        removed_at: true,
        room: { select: { event_id: true } },
      },
    });
    const c =
      context ??
      (await this.access.forEvent(message.room.event_id, user.userId, tx));
    if (!c.access.permissions.read) throw notFound();
    return { message, context: c };
  }

  private async messageContext(messageId: number, user: AuthUser) {
    const message = await this.prisma.chat_message.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        room_id: true,
        author_id: true,
        kind: true,
        requires_ack: true,
        created_at: true,
        deleted_at: true,
        removed_at: true,
        room: { select: { event_id: true } },
      },
    });
    if (!message) throw notFound();
    let context: ChatRoomContext;
    try {
      context = await this.access.forEvent(message.room.event_id, user.userId);
    } catch {
      throw notFound();
    }
    if (!context.access.permissions.read) throw notFound();
    return { message, context };
  }

  private async advanceRead(
    db: Tx | PrismaService,
    roomId: number,
    userId: number,
    messageId: number,
  ) {
    await db.$executeRaw`
      INSERT INTO chat_member_state (room_id, user_id, last_read_message_id, muted, digest_message_id, updated_at)
      VALUES (${roomId}, ${userId}, ${messageId}, false, 0, NOW(3))
      ON DUPLICATE KEY UPDATE
        last_read_message_id = GREATEST(last_read_message_id, VALUES(last_read_message_id)),
        updated_at = NOW(3)`;
  }

  /**
   * Notifications d'un nouveau message (dans la transaction) : mentions, réponse directe, annonce,
   * puis « nouveaux messages » regroupés par salon pour les autres participants non silencieux.
   * Un destinataire reçoit au plus une notification par message.
   */
  private async notifyNew(
    tx: Tx,
    p: {
      context: ChatRoomContext;
      members: RoomMembers;
      messageId: number;
      authorId: number;
      authorRole: chat_role;
      kind: 'message' | 'announcement';
      recipients: Map<number, chat_mention_source>;
      replyAuthor: number | null;
    },
  ) {
    const { context: c, members, messageId } = p;
    const roomId = c.roomId;
    const others = [...members.roles.keys()].filter((id) => id !== p.authorId);
    const states = new Map(
      (
        await tx.chat_member_state.findMany({
          where: { room_id: roomId, user_id: { in: others } },
          select: { user_id: true, muted: true, last_read_message_id: true },
        })
      ).map((s) => [s.user_id, s]),
    );
    const done = new Set<number>();
    await this.notifyMentions(tx, c, messageId, p.authorRole, p.recipients);
    p.recipients.forEach((_s, id) => done.add(id));

    const items: NotificationInput[] = [];
    if (p.kind === 'announcement') {
      for (const id of others) {
        if (done.has(id)) continue;
        done.add(id);
        items.push({
          userId: id,
          kind: 'chat_announcement',
          title: 'Nouvelle annonce',
          body: `L'équipe a publié une annonce dans la conversation « ${this.eventLabel(c)} ».`,
          link: linkOf(roomId, messageId),
          resourceType: 'chat_message',
          resourceId: messageId,
          eventId: c.eventId,
          dedupeKey: `chat-announcement:${messageId}`,
          email: true,
        });
      }
    }
    if (
      p.replyAuthor !== null &&
      p.replyAuthor !== p.authorId &&
      members.roles.has(p.replyAuthor) &&
      !done.has(p.replyAuthor)
    ) {
      done.add(p.replyAuthor);
      // Silencieux : réponse directe non notifiée (compteur conservé)
      if (!states.get(p.replyAuthor)?.muted) {
        await tx.chat_mention.createMany({
          data: [
            { message_id: messageId, user_id: p.replyAuthor, source: 'reply' },
          ],
          skipDuplicates: true,
        });
        const pref = await tx.chat_preference.findUnique({
          where: { user_id: p.replyAuthor },
          select: { reply_email: true },
        });
        items.push({
          userId: p.replyAuthor,
          kind: 'chat_reply',
          title: 'Réponse à votre message',
          body: `Quelqu'un a répondu à votre message dans la conversation « ${this.eventLabel(c)} ».`,
          link: linkOf(roomId, messageId),
          resourceType: 'chat_message',
          resourceId: messageId,
          eventId: c.eventId,
          dedupeKey: `chat-reply:${messageId}`,
          email: !!pref?.reply_email,
        });
      }
    }
    for (const id of others) {
      if (done.has(id)) continue;
      const s = states.get(id);
      if (s?.muted) continue;
      // Regroupement : une notification par salon tant que la lecture n'a pas avancé
      items.push({
        userId: id,
        kind: 'chat_messages',
        title: 'Nouveaux messages',
        body: `Nouveaux messages dans la conversation « ${this.eventLabel(c)} ».`,
        link: linkOf(roomId),
        resourceType: 'chat_room',
        resourceId: roomId,
        eventId: c.eventId,
        dedupeKey: `chat-messages:${roomId}:${s?.last_read_message_id ?? 0}`,
        email: false,
      });
    }
    if (items.length) await notify(tx, items, p.authorId);
    return others;
  }

  /** Mentions : une ligne et une notification par message et destinataire (jamais deux). */
  private async notifyMentions(
    tx: Tx,
    c: ChatRoomContext,
    messageId: number,
    authorRole: chat_role,
    recipients: Map<number, chat_mention_source>,
  ) {
    if (recipients.size === 0) return;
    const ids = [...recipients.keys()];
    const before = new Set(
      (
        await tx.chat_mention.findMany({
          where: { message_id: messageId, user_id: { in: ids } },
          select: { user_id: true },
        })
      ).map((m) => m.user_id),
    );
    await tx.chat_mention.createMany({
      data: [...recipients].map(([user_id, source]) => ({
        message_id: messageId,
        user_id,
        source,
      })),
      skipDuplicates: true,
    });
    const fresh = ids.filter((id) => !before.has(id));
    if (fresh.length === 0) return;
    const team = authorRole !== 'volunteer';
    const prefs = team
      ? new Map<number, boolean>()
      : new Map(
          (
            await tx.chat_preference.findMany({
              where: { user_id: { in: fresh } },
              select: { user_id: true, mention_email: true },
            })
          ).map((p) => [p.user_id, p.mention_email]),
        );
    await notify(
      tx,
      fresh.map(
        (userId): NotificationInput => ({
          userId,
          kind: 'chat_mention',
          title:
            recipients.get(userId) === 'all'
              ? "Message de l'équipe à tous les participants"
              : recipients.get(userId) === 'task'
                ? 'Message à votre mission'
                : 'Vous avez été mentionné',
          body: `Dans la conversation « ${this.eventLabel(c)} ».`,
          link: linkOf(c.roomId, messageId),
          resourceType: 'chat_message',
          resourceId: messageId,
          eventId: c.eventId,
          dedupeKey: `chat-mention:${messageId}`,
          // Mention par l'équipe : e-mail systématique ; par un bénévole : préférence (oui par défaut)
          email: team ? true : (prefs.get(userId) ?? true),
        }),
      ),
    );
  }

  private async broadcastUpdate(
    eventId: number,
    roomId: number,
    messageId: number,
  ) {
    const view = await this.publicView(messageId);
    if (view)
      await this.realtime.toRoom(eventId, roomId, 'message:updated', view);
  }

  /** Vue d'un message pour le lecteur (après une action de modération). */
  view(messageId: number, user: AuthUser) {
    return this.single(messageId, user);
  }

  private async single(messageId: number, user: AuthUser) {
    const row = await this.prisma.chat_message.findUniqueOrThrow({
      where: { id: messageId },
      select: { ...MESSAGE_SELECT, room: { select: { event_id: true } } },
    });
    const c = await this.access.forEvent(row.room.event_id, user.userId);
    return (await this.views([row], c, user.userId))[0];
  }

  /** Vue commune diffusée en temps réel (sans donnée propre à un lecteur). */
  private async publicView(messageId: number) {
    const row = await this.prisma.chat_message.findUnique({
      where: { id: messageId },
      select: MESSAGE_SELECT,
    });
    if (!row) return null;
    return (await this.views([row], null, null))[0];
  }

  /**
   * Vues des messages. Supprimé ou retiré : emplacement seul (aucun texte, mention, réaction ni
   * aperçu). Rôle de l'auteur = rôle figé à l'envoi. `viewer` nul = vue diffusée.
   */
  private async views(
    rows: MessageRow[],
    c: ChatRoomContext | null,
    viewerId: number | null,
  ) {
    if (rows.length === 0) return [];
    const userIds = new Set<number>();
    const taskIds = new Set<number>();
    for (const r of rows) {
      if (r.author_id !== null) userIds.add(r.author_id);
      if (r.reply_to?.author_id) userIds.add(r.reply_to.author_id);
      if (!isGone(this.state(r))) {
        const m = storedMentions(r.mentions);
        m.users.forEach((id) => userIds.add(id));
        m.tasks.forEach((id) => taskIds.add(id));
      }
    }
    const [identities, tasks, mine, files] = await Promise.all([
      this.chat.identities([...userIds]),
      taskIds.size
        ? this.prisma.task.findMany({
            where: { id: { in: [...taskIds] } },
            select: { id: true, name: true },
          })
        : ([] as { id: number; name: string }[]),
      viewerId !== null
        ? this.prisma.chat_announcement_ack.findMany({
            where: {
              user_id: viewerId,
              message_id: {
                in: rows
                  .filter((r) => r.kind === 'announcement')
                  .map((r) => r.id),
              },
            },
            select: { message_id: true },
          })
        : ([] as { message_id: number }[]),
      attachmentsByMessage(
        this.prisma,
        rows
          .filter((r) => !isGone(this.state(r)) && r.attachment_count > 0)
          .map((r) => r.id),
      ),
    ]);
    const who = new Map<number, PublicIdentity>(
      identities.map((i) => [i.userId, i]),
    );
    const taskName = new Map(tasks.map((t) => [t.id, t.name]));
    const acked = new Set(mine.map((a) => a.message_id));
    const team = !!c?.access.role && TEAM_ROLES.includes(c.access.role);
    // Lot 7h : retrait possible par le lecteur (équipe, hiérarchie, jamais son propre message)
    const roles =
      c && viewerId !== null && c.access.permissions.moderate
        ? ((await this.access.roomMembers(c.eventId))?.roles ?? null)
        : null;
    return rows.map((r) => {
      const gone = isGone(this.state(r));
      const m = gone ? EMPTY_MENTIONS : storedMentions(r.mentions);
      const reactions = new Map<string, number[]>();
      if (!gone)
        for (const x of r.reactions) {
          const list = reactions.get(x.emoji) ?? [];
          list.push(x.user_id);
          reactions.set(x.emoji, list);
        }
      const parent = r.reply_to;
      const parentGone =
        !!parent && (!!parent.deleted_at || !!parent.removed_at);
      return {
        id: r.id,
        roomId: r.room_id,
        clientId: r.client_id,
        kind: r.kind,
        status: r.removed_at ? 'removed' : r.deleted_at ? 'deleted' : 'active',
        title: gone ? null : r.title,
        body: gone ? null : r.body,
        author: r.author_id !== null ? (who.get(r.author_id) ?? null) : null,
        authorId: r.author_id,
        authorRole: r.author_role,
        createdAt: r.created_at,
        editedAt: gone ? null : r.edited_at,
        editableUntil: editableUntil(r.created_at),
        version: r.version,
        replyTo: parent
          ? {
              id: parent.id,
              author: parent.author_id
                ? (who.get(parent.author_id) ?? null)
                : null,
              excerpt: parentGone
                ? null
                : excerpt(
                    parent.kind === 'announcement' ? parent.title : parent.body,
                  ),
              available: !parentGone,
            }
          : null,
        mentions: {
          users: m.users.map((id) => ({
            userId: id,
            firstName: who.get(id)?.firstName ?? null,
            lastInitial: who.get(id)?.lastInitial ?? null,
          })),
          tasks: m.tasks.map((id) => ({
            taskId: id,
            name: taskName.get(id) ?? null,
          })),
          all: m.all,
        },
        reactions: [...reactions].map(([emoji, users]) => ({
          emoji,
          count: users.length,
          userIds: users,
        })),
        pinned: !gone && !!r.pin,
        requiresAck: !gone && r.requires_ack,
        ackedByMe: viewerId !== null ? acked.has(r.id) : undefined,
        // Suivi agrégé des confirmations : équipe habilitée seulement
        ackCount: team && r.requires_ack ? r._count.acks : undefined,
        attachmentCount: gone ? 0 : r.attachment_count,
        attachments: gone ? [] : (files.get(r.id) ?? []),
        mine: viewerId !== null ? r.author_id === viewerId : undefined,
        moderatable:
          roles && c && viewerId !== null
            ? !gone &&
              outranks(
                c.access.role,
                viewerId,
                r.author_id,
                r.author_id !== null ? roles.get(r.author_id) : null,
                r.author_role,
              )
            : undefined,
      };
    });
  }
}
