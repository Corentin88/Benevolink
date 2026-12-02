import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'prisma/generated/prisma/client';
import type {
  chat_report_reason,
  chat_report_target,
  chat_role,
} from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { notify } from 'src/notification/notify';
import { ChatAccessService } from './chat-access.service';
import {
  ChatModerationService,
  RC,
  ruleText,
  type EvidenceFile,
  type RemovalResult,
} from './chat-moderation.service';
import {
  TEAM,
  canReporterEscalate,
  openKey,
  reportRoute,
  retentionEnd,
} from './chat-moderation-rules';
import { ChatRealtimeService } from './chat-realtime.service';

type Tx = Prisma.TransactionClient;

const REASONS: chat_report_reason[] = [
  'harassment',
  'discrimination',
  'threat',
  'spam',
  'personal_data',
  'inappropriate',
  'abuse_of_power',
  'other',
];
const TARGETS: chat_report_target[] = [
  'message',
  'attachment',
  'announcement',
  'behavior',
  'moderation',
];
const CONTEXT_SIZE = 5;

/** Erreurs au format des signalements (partagées avec ChatReportAdminService). */
export const fail = {
  bad: (message: string, code: string) =>
    new BadRequestException({ statusCode: 400, message, code }),
  forbidden: (message: string, code: string) =>
    new ForbiddenException({ statusCode: 403, message, code }),
  conflict: (message: string, code: string) =>
    new ConflictException({ statusCode: 409, message, code }),
  notFound: (message = 'Signalement introuvable.', code = 'REPORT_NOT_FOUND') =>
    new NotFoundException({ statusCode: 404, message, code }),
};

export interface CreateReportInput {
  roomId?: unknown;
  targetType?: unknown;
  messageId?: unknown;
  attachmentId?: unknown;
  userId?: unknown;
  moderationId?: unknown;
  reason?: unknown;
  details?: unknown;
  toAdmin?: unknown;
}

export interface DecisionInput {
  decision?: unknown;
  note?: unknown;
  remove?: unknown;
  restore?: unknown;
  warn?: unknown;
  liftExclusion?: unknown;
  suspend?: unknown;
}

const int = (v: unknown) => {
  const n = Number(v);
  return v !== undefined && v !== null && Number.isInteger(n) && n > 0
    ? n
    : null;
};

/**
 * Signalements et contestations du chat (lot 7i, règle 12). Le déclarant n'est jamais révélé à
 * la personne visée ni à l'équipe ; seule l'administration le voit. Les preuves nécessaires sont
 * figées à la création (texte, contexte précédent, copies isolées des fichiers) et survivent à
 * la purge du salon jusqu'à la résolution + 3 mois. Consultations et décisions administratives
 * journalisées dans `admin_action_log` ; l'administration n'a aucun accès libre aux salons.
 */
@Injectable()
export class ChatReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly moderation: ChatModerationService,
    private readonly realtime: ChatRealtimeService,
    private readonly storage: FileStorageService,
  ) {}

  // ── Déclarant ──

  async create(user: AuthUser, input: CreateReportInput) {
    const targetType = input.targetType as chat_report_target;
    if (!TARGETS.includes(targetType))
      throw fail.bad('Cible de signalement invalide.', 'INVALID_TARGET');
    const reason = input.reason as chat_report_reason;
    if (!REASONS.includes(reason))
      throw fail.bad('Choisissez un motif.', 'REASON_REQUIRED');
    const details =
      input.details === undefined ||
      input.details === null ||
      input.details === ''
        ? null
        : ruleText(input.details, 1, 1000, 'Précisions');
    if (targetType === 'moderation')
      return this.contest(user, input, reason, details);

    const roomId = int(input.roomId);
    if (!roomId) throw fail.bad('Salon invalide.', 'INVALID_TARGET');
    const c = await this.access.forRoom(roomId, user.userId);
    if (!c.access.permissions.report)
      throw fail.forbidden('Cette conversation a expiré.', 'CHAT_EXPIRED');
    const target = await this.resolveTarget(
      roomId,
      c.eventId,
      user.userId,
      targetType,
      input,
    );
    const members = await this.access.roomMembers(c.eventId);
    const targetRole: chat_role | null =
      (target.userId ? members?.roles.get(target.userId) : null) ??
      target.frozenRole;
    const { route, routeReason } = reportRoute({
      toAdmin: input.toAdmin === true,
      targetType: target.type,
      reason,
      targetRole,
    });
    const files = await this.moderation.copyToEvidence(target.attachmentIds);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const report = await tx.chat_report.create({
          data: {
            event_id: c.eventId,
            room_id: roomId,
            reporter_id: user.userId,
            target_type: target.type,
            message_id: target.messageId,
            attachment_id: target.attachmentId,
            target_user_id: target.userId,
            target_role: targetRole,
            reason,
            details,
            route,
            route_reason: routeReason,
            open_key: openKey(user.userId, {
              targetType: target.type,
              messageId: target.messageId,
              attachmentId: target.attachmentId,
              userId: target.userId,
              eventId: c.eventId,
            }),
          },
          select: { id: true },
        });
        await this.snapshot(tx, report.id, c.eventId, roomId, target, files);
        if (route === 'team' && members) {
          const team = [...members.roles]
            .filter(([id, role]) => TEAM.includes(role) && id !== target.userId)
            .map(([id]) => id);
          await notify(
            tx,
            team.map((userId) => ({
              userId,
              kind: 'chat_report_received' as const,
              title: 'Nouveau signalement',
              body: `Un signalement est à examiner dans la conversation « ${(c.event.name ?? 'Événement').slice(0, 80)} ».`,
              link: `/mes-conversations/${roomId}?panneau=signalements`,
              resourceType: 'chat_report',
              resourceId: report.id,
              eventId: c.eventId,
              dedupeKey: `chat-report:${report.id}`,
              email: false,
            })),
            user.userId,
          );
        }
        return report.id;
      }, RC);
      return { id, route, status: 'open' as const };
    } catch (e) {
      await this.moderation.dropEvidenceFiles(files);
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw fail.conflict(
          'Vous avez déjà signalé ce contenu : le dossier est en cours d’examen.',
          'REPORT_EXISTS',
        );
      throw e;
    }
  }

  /** Contestation d'une décision de l'équipe : toujours vers l'administration. */
  private async contest(
    user: AuthUser,
    input: CreateReportInput,
    reason: chat_report_reason,
    details: string | null,
  ) {
    const moderationId = int(input.moderationId);
    const mod = moderationId
      ? await this.prisma.chat_moderation.findUnique({
          where: { id: moderationId },
        })
      : null;
    if (!mod || mod.target_user_id !== user.userId)
      throw fail.notFound('Décision introuvable.', 'DECISION_NOT_FOUND');
    if (
      mod.actor_role === 'admin' ||
      ![
        'message_removed',
        'attachment_removed',
        'warning',
        'exclusion',
      ].includes(mod.kind)
    )
      throw fail.conflict(
        'Cette décision ne peut pas être contestée ici.',
        'NOT_CONTESTABLE',
      );
    if (mod.kind === 'exclusion') {
      const x = mod.exclusion_id
        ? await this.prisma.event_exclusion.findUnique({
            where: { id: mod.exclusion_id },
          })
        : null;
      if (!x || x.active_user_id === null)
        throw fail.conflict(
          'Cette exclusion n’est plus en vigueur.',
          'NOT_CONTESTABLE',
        );
    }
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const report = await tx.chat_report.create({
          data: {
            event_id: mod.event_id,
            room_id: mod.room_id,
            reporter_id: user.userId,
            target_type: 'moderation',
            message_id: mod.message_id,
            attachment_id: mod.attachment_id,
            target_user_id: mod.actor_id,
            target_role: mod.actor_role as chat_role,
            moderation_id: mod.id,
            reason,
            details,
            route: 'admin',
            route_reason: 'contest',
            open_key: openKey(user.userId, {
              targetType: 'moderation',
              moderationId: mod.id,
              eventId: mod.event_id,
            }),
          },
          select: { id: true },
        });
        // Preuves de la décision contestée : rattachées au dossier (conservées avec lui)
        await tx.chat_evidence.updateMany({
          where: { moderation_id: mod.id, report_id: null },
          data: { report_id: report.id, release_after: null },
        });
        return report.id;
      }, RC);
      return { id, route: 'admin' as const, status: 'open' as const };
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw fail.conflict(
          'Une contestation est déjà en cours.',
          'REPORT_EXISTS',
        );
      throw e;
    }
  }

  async mine(user: AuthUser, cursor?: number, limit = 20) {
    const take = Math.min(Math.max(limit, 1), 50);
    const rows = await this.prisma.chat_report.findMany({
      where: {
        reporter_id: user.userId,
        ...(cursor ? { id: { lt: cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      include: { event: { select: { name: true } } },
    });
    const page = rows.slice(0, take);
    const now = new Date();
    return {
      items: page.map((r) => this.myView(r, now)),
      nextCursor: rows.length > take ? page[page.length - 1].id : null,
    };
  }

  async escalate(id: number, user: AuthUser) {
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat_report WHERE id = ${id} FOR UPDATE`;
      const r = await tx.chat_report.findUnique({ where: { id } });
      if (!r) throw fail.notFound();
      let by: 'reporter' | 'team';
      if (r.reporter_id === user.userId) {
        if (!canReporterEscalate(r, now))
          throw fail.conflict(
            'Ce signalement pourra être transmis à l’administration 72 h après son dépôt s’il n’a pas été traité.',
            'REPORT_NOT_ESCALABLE',
          );
        by = 'reporter';
      } else {
        await this.teamOf(tx, r.event_id, user);
        if (r.route !== 'team' || r.status !== 'open')
          throw fail.conflict(
            'Ce signalement n’est plus traité par l’équipe.',
            'REPORT_NOT_ESCALABLE',
          );
        by = 'team';
      }
      await tx.chat_report.update({
        where: { id },
        data: {
          route: 'admin',
          route_reason: by === 'reporter' ? 'unresolved' : 'team_escalated',
          escalated_at: now,
          version: { increment: 1 },
        },
      });
      return by;
    }, RC);
    if (result === 'reporter') {
      const r = await this.prisma.chat_report.findUniqueOrThrow({
        where: { id },
        include: { event: { select: { name: true } } },
      });
      return this.myView(r, now);
    }
    return (await this.teamViews([id], user.userId))[0];
  }

  // ── Équipe de l'événement ──

  async teamList(
    roomId: number,
    user: AuthUser,
    status = 'open',
    cursor?: number,
    limit = 20,
  ) {
    const room = await this.prisma.chat_room.findUnique({
      where: { id: roomId },
      select: { event_id: true },
    });
    if (!room) throw fail.notFound('Salon introuvable', 'CHAT_ROOM_NOT_FOUND');
    const c = await this.access.forEvent(room.event_id, user.userId);
    if (!c.access.permissions.moderate)
      throw fail.forbidden(
        'Réservé à l’équipe de l’événement.',
        'MODERATION_FORBIDDEN',
      );
    const take = Math.min(Math.max(limit, 1), 50);
    const base = { event_id: room.event_id, route: 'team' as const };
    const [rows, openCount] = await Promise.all([
      this.prisma.chat_report.findMany({
        where: {
          ...base,
          status: status === 'closed' ? { not: 'open' } : 'open',
          ...(cursor ? { id: { lt: cursor } } : {}),
        },
        orderBy: { id: 'desc' },
        take: take + 1,
        select: { id: true },
      }),
      this.prisma.chat_report.count({ where: { ...base, status: 'open' } }),
    ]);
    const ids = rows.slice(0, take).map((r) => r.id);
    return {
      items: await this.teamViews(ids, user.userId),
      nextCursor: rows.length > take ? ids[ids.length - 1] : null,
      openCount,
    };
  }

  async teamDecide(id: number, user: AuthUser, input: DecisionInput) {
    const decision = this.decisionOf(input);
    const note = ruleText(input.note, 3, 1000, 'Note');
    const remove = input.remove === true;
    const warn = input.warn === true;
    if (decision === 'rejected' && (remove || warn))
      throw fail.bad(
        'Un signalement rejeté n’entraîne aucune action.',
        'INVALID_DECISION',
      );
    const head = await this.prisma.chat_report.findUnique({ where: { id } });
    if (!head) throw fail.notFound();
    const files = remove ? await this.removalFiles(head) : [];
    let after: RemovalResult | null = null;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM chat_report WHERE id = ${id} FOR UPDATE`;
        const r = await tx.chat_report.findUniqueOrThrow({ where: { id } });
        const c = await this.teamOf(tx, r.event_id, user);
        if (r.route !== 'team' || r.status !== 'open')
          throw fail.conflict(
            'Ce signalement n’est plus à traiter par l’équipe.',
            'REPORT_CLOSED',
          );
        if (r.reporter_id === user.userId)
          throw fail.forbidden(
            'Vous ne pouvez pas statuer sur votre propre signalement.',
            'SELF_DECISION',
          );
        const actor = { id: user.userId, role: c.access.role! };
        if (remove)
          after = await this.applyRemoval(tx, r, actor, note, files, c);
        if (warn) {
          if (!r.target_user_id)
            throw fail.bad('Aucune personne à avertir.', 'INVALID_DECISION');
          await this.moderation.applyWarning(tx, {
            eventId: r.event_id,
            roomId: r.room_id,
            actor,
            targetId: r.target_user_id,
            reason: note,
            messageId: r.message_id,
            reportId: r.id,
            context: c,
          });
        }
        await this.close(tx, r.id, decision, note, user.userId, c.access.role!);
      }, RC);
    } catch (e) {
      await this.moderation.dropEvidenceFiles(files);
      throw e;
    }
    if (after) await this.moderation.afterRemoval(after);
    return (await this.teamViews([id], user.userId))[0];
  }

  // ── Interne ──

  decisionOf(input: DecisionInput) {
    if (input.decision !== 'upheld' && input.decision !== 'rejected')
      throw fail.bad('Décision invalide.', 'INVALID_DECISION');
    return input.decision;
  }

  private async teamOf(tx: Tx, eventId: number, user: AuthUser) {
    const c = await this.access.forEvent(eventId, user.userId, tx);
    if (!c.access.permissions.moderate || !c.access.role)
      throw fail.forbidden(
        'Réservé à l’équipe de l’événement.',
        'MODERATION_FORBIDDEN',
      );
    return c;
  }

  async removalFiles(r: {
    message_id: number | null;
    attachment_id: number | null;
    target_type: chat_report_target;
  }) {
    if (r.target_type === 'attachment' && r.attachment_id)
      return this.moderation.copyToEvidence([r.attachment_id]);
    if (r.message_id) {
      const rows = await this.prisma.chat_attachment.findMany({
        where: { message_id: r.message_id },
        select: { id: true },
      });
      // Fichiers déjà conservés pour ce dossier : aucune nouvelle copie nécessaire
      return this.moderation.copyToEvidence(rows.map((x) => x.id));
    }
    return [];
  }

  async applyRemoval(
    tx: Tx,
    r: {
      id: number;
      target_type: chat_report_target;
      message_id: number | null;
      attachment_id: number | null;
    },
    actor: { id: number; role: chat_role | 'admin' },
    note: string,
    files: EvidenceFile[],
    context?: Awaited<ReturnType<ChatAccessService['forEvent']>>,
  ) {
    if (r.target_type === 'attachment' && r.attachment_id)
      return this.moderation.applyRemoveAttachment(tx, {
        attachmentId: r.attachment_id,
        actor,
        reason: note,
        files,
        reportId: r.id,
        context,
      });
    if (
      (r.target_type === 'message' || r.target_type === 'announcement') &&
      r.message_id
    )
      return this.moderation.applyRemoveMessage(tx, {
        messageId: r.message_id,
        actor,
        reason: note,
        files,
        reportId: r.id,
        context,
      });
    throw fail.bad(
      'Aucun contenu à retirer pour ce signalement.',
      'INVALID_DECISION',
    );
  }

  async close(
    tx: Tx,
    id: number,
    decision: 'upheld' | 'rejected',
    note: string,
    deciderId: number,
    role: string,
  ) {
    const now = new Date();
    const purgeAfter = retentionEnd(now);
    const r = await tx.chat_report.update({
      where: { id },
      data: {
        status: decision,
        decided_by_id: deciderId,
        decided_role: role,
        decision_note: note,
        decided_at: now,
        purge_after: purgeAfter,
        open_key: null,
        version: { increment: 1 },
      },
      select: { reporter_id: true, event_id: true },
    });
    // Preuves et décisions conservées trois mois après la résolution
    await tx.chat_evidence.updateMany({
      where: { report_id: id },
      data: { release_after: purgeAfter },
    });
    if (r.reporter_id)
      await notify(
        tx,
        [
          {
            userId: r.reporter_id,
            kind: 'chat_report_decision',
            title: 'Signalement traité',
            body:
              decision === 'upheld'
                ? 'Votre signalement a été examiné et retenu.'
                : 'Votre signalement a été examiné et n’a pas été retenu.',
            link: `/moderation?tab=signalements&report=${id}`,
            resourceType: 'chat_report',
            resourceId: id,
            eventId: r.event_id,
            dedupeKey: `chat-report-decision:${id}`,
            email: true,
          },
        ],
        deciderId,
      );
  }

  /** Cible contrôlée : contenu de CE salon, jamais le sien ; rôle figé du contenu. */
  private async resolveTarget(
    roomId: number,
    eventId: number,
    userId: number,
    type: chat_report_target,
    input: CreateReportInput,
  ): Promise<ReportTarget> {
    if (type === 'attachment') {
      const id = int(input.attachmentId);
      const a = id
        ? await this.prisma.chat_attachment.findFirst({
            where: {
              id,
              room_id: roomId,
              status: 'available',
              message_id: { not: null },
            },
            select: {
              id: true,
              uploader_id: true,
              uploader_team: true,
              message_id: true,
              message: {
                select: {
                  author_role: true,
                  deleted_at: true,
                  removed_at: true,
                },
              },
            },
          })
        : null;
      if (!a || a.message?.deleted_at || a.message?.removed_at)
        throw fail.notFound('Fichier introuvable.', 'ATTACHMENT_NOT_FOUND');
      if (a.uploader_id === userId)
        throw fail.bad(
          'Vous ne pouvez pas signaler votre propre contenu.',
          'SELF_REPORT',
        );
      return {
        type,
        messageId: a.message_id,
        attachmentId: a.id,
        userId: a.uploader_id,
        frozenRole:
          a.message?.author_role ??
          (a.uploader_team ? 'co_organizer' : 'volunteer'),
        attachmentIds: [a.id],
      };
    }
    if (type === 'behavior') {
      const target = int(input.userId);
      if (!target) throw fail.bad('Participant invalide.', 'INVALID_TARGET');
      if (target === userId)
        throw fail.bad(
          'Vous ne pouvez pas vous signaler vous-même.',
          'SELF_REPORT',
        );
      const members = await this.access.roomMembers(eventId);
      const authored = await this.prisma.chat_message.findFirst({
        where: { room_id: roomId, author_id: target },
        select: { author_role: true },
        orderBy: { id: 'desc' },
      });
      if (!members?.roles.has(target) && !authored)
        throw fail.notFound('Participant introuvable.', 'INVALID_TARGET');
      const messageId = int(input.messageId);
      const m = messageId
        ? await this.prisma.chat_message.findFirst({
            where: { id: messageId, room_id: roomId, author_id: target },
            select: { id: true },
          })
        : null;
      return {
        type,
        messageId: m?.id ?? null,
        attachmentId: null,
        userId: target,
        frozenRole: authored?.author_role ?? null,
        attachmentIds: [],
      };
    }
    const id = int(input.messageId);
    const m = id
      ? await this.prisma.chat_message.findFirst({
          where: { id, room_id: roomId, deleted_at: null, removed_at: null },
          select: {
            id: true,
            author_id: true,
            author_role: true,
            kind: true,
            attachments: {
              where: { status: 'available' },
              select: { id: true },
            },
          },
        })
      : null;
    if (!m)
      throw fail.notFound('Message introuvable.', 'CHAT_MESSAGE_NOT_FOUND');
    if (m.author_id === userId)
      throw fail.bad(
        'Vous ne pouvez pas signaler votre propre contenu.',
        'SELF_REPORT',
      );
    return {
      type: m.kind === 'announcement' ? 'announcement' : 'message',
      messageId: m.id,
      attachmentId: null,
      userId: m.author_id,
      frozenRole: m.author_role,
      attachmentIds: m.attachments.map((a) => a.id),
    };
  }

  /** Preuves figées : texte, contexte précédent, fichiers (copies déjà faites). */
  private async snapshot(
    tx: Tx,
    reportId: number,
    eventId: number,
    roomId: number,
    t: ReportTarget,
    files: EvidenceFile[],
  ) {
    let message: {
      id: number;
      body: string | null;
      title: string | null;
      author_id: number | null;
      author_role: chat_role;
      created_at: Date;
    } | null = null;
    if (t.messageId)
      message = await tx.chat_message.findUnique({
        where: { id: t.messageId },
        select: {
          id: true,
          body: true,
          title: true,
          author_id: true,
          author_role: true,
          created_at: true,
        },
      });
    const before = await tx.chat_message.findMany({
      where: {
        room_id: roomId,
        deleted_at: null,
        removed_at: null,
        ...(message
          ? { id: { lt: message.id } }
          : t.userId
            ? { author_id: t.userId }
            : { id: -1 }),
      },
      orderBy: { id: 'desc' },
      take: CONTEXT_SIZE,
      select: {
        id: true,
        author_id: true,
        author_role: true,
        body: true,
        title: true,
        created_at: true,
      },
    });
    const context = before.reverse().map((x) => ({
      id: x.id,
      authorId: x.author_id,
      authorRole: x.author_role,
      body: x.body ?? x.title,
      createdAt: x.created_at.toISOString(),
    }));
    if (t.type !== 'attachment')
      await tx.chat_evidence.create({
        data: {
          event_id: eventId,
          message_id: message?.id ?? null,
          body: message?.body ?? null,
          title: message?.title ?? null,
          author_id: message?.author_id ?? t.userId,
          author_role: message?.author_role ?? t.frozenRole,
          message_created_at: message?.created_at ?? null,
          reason: 'report',
          report_id: reportId,
          context,
        },
      });
    for (const id of t.attachmentIds)
      await this.moderation.attachEvidence(tx, id, files, {
        eventId,
        reportId,
        moderationId: null,
        authorRole: t.frozenRole,
      });
    if (t.type === 'attachment' && context.length)
      await tx.chat_evidence.updateMany({
        where: { report_id: reportId, attachment_id: t.attachmentId },
        data: { context },
      });
  }

  private myView(
    r: {
      id: number;
      target_type: chat_report_target;
      reason: chat_report_reason;
      route: 'team' | 'admin';
      status: 'open' | 'upheld' | 'rejected';
      created_at: Date;
      decided_at: Date | null;
      decision_note: string | null;
      event_id: number;
      event: { name: string | null };
    },
    now: Date,
  ) {
    return {
      id: r.id,
      targetType: r.target_type,
      reason: r.reason,
      route: r.route,
      status: r.status,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      decisionNote: r.decision_note,
      event: { id: r.event_id, name: r.event.name },
      canEscalate: canReporterEscalate(r, now),
    };
  }

  private async teamViews(ids: number[], viewerId: number) {
    if (ids.length === 0) return [];
    const rows = await this.prisma.chat_report.findMany({
      where: { id: { in: ids } },
      orderBy: { id: 'desc' },
    });
    const [who, evidence, messages, files] = await Promise.all([
      this.moderation.identityMap(rows.map((r) => r.target_user_id)),
      this.prisma.chat_evidence.findMany({
        where: { report_id: { in: ids }, attachment_id: null },
        select: {
          report_id: true,
          body: true,
          title: true,
          message_created_at: true,
          message_id: true,
        },
      }),
      this.prisma.chat_message.findMany({
        where: {
          id: { in: rows.flatMap((r) => (r.message_id ? [r.message_id] : [])) },
        },
        select: { id: true, deleted_at: true, removed_at: true },
      }),
      this.prisma.chat_attachment.findMany({
        where: {
          id: {
            in: rows.flatMap((r) => (r.attachment_id ? [r.attachment_id] : [])),
          },
        },
        select: { id: true, original_name: true, status: true },
      }),
    ]);
    return rows.map((r) => {
      const ev = evidence.find(
        (e) => e.report_id === r.id && e.message_id === r.message_id,
      );
      const live = messages.find((m) => m.id === r.message_id);
      const file = files.find((f) => f.id === r.attachment_id);
      return {
        id: r.id,
        targetType: r.target_type,
        reason: r.reason,
        details: r.details,
        createdAt: r.created_at,
        status: r.status,
        decidedAt: r.decided_at,
        decisionNote: r.decision_note,
        target: {
          user: r.target_user_id ? (who.get(r.target_user_id) ?? null) : null,
          userRole: r.target_role,
          message: r.message_id
            ? {
                id: r.message_id,
                title: ev?.title ?? null,
                body: ev?.body ?? null,
                createdAt: ev?.message_created_at ?? null,
                available: !!live && !live.deleted_at && !live.removed_at,
              }
            : null,
          attachment: file
            ? {
                id: file.id,
                name: file.original_name,
                available: file.status === 'available',
              }
            : null,
        },
        // Le déclarant ne statue jamais sur son propre signalement (identité jamais affichée)
        canDecide: r.status === 'open' && r.reporter_id !== viewerId,
      };
    });
  }
}

interface ReportTarget {
  type: chat_report_target;
  messageId: number | null;
  attachmentId: number | null;
  userId: number | null;
  frozenRole: chat_role | null;
  attachmentIds: number[];
}

/** Suspension individuelle : sessions révoquées (refresh effacé), une seule active. */
export async function suspendAccount(
  tx: Tx,
  userId: number,
  reason: string,
  reportId: number | null,
  adminId: number,
) {
  await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
  const u = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { suspended_at: true, role: true },
  });
  if (u.role === 'admin')
    throw new ConflictException({
      statusCode: 409,
      message: 'Un administrateur ne peut pas être suspendu ici.',
      code: 'ACTION_UNAVAILABLE',
    });
  if (u.suspended_at) return;
  const now = new Date();
  await tx.user.update({
    where: { id: userId },
    data: { suspended_at: now, refreshToken: null },
  });
  await tx.account_suspension.create({
    data: {
      user_id: userId,
      active_user_id: userId,
      reason,
      report_id: reportId,
      suspended_by: adminId,
      created_at: now,
    },
  });
  await tx.admin_action_log.create({
    data: {
      actor_id: adminId,
      entity: 'account',
      entity_key: String(userId),
      action: 'suspended',
      details: { reportId },
      created_at: now,
    },
  });
  await notify(
    tx,
    [
      {
        userId,
        kind: 'account_suspension',
        title: 'Compte suspendu',
        body: 'L’administration a suspendu votre compte à la suite d’un signalement. Vous ne pouvez plus vous connecter tant que la suspension est en vigueur.',
        link: '/moderation',
        resourceType: 'account',
        resourceId: userId,
        eventId: null,
        dedupeKey: `account-suspension:${userId}:${now.getTime()}`,
        email: true,
      },
    ],
    adminId,
  );
}
