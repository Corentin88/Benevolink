import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'prisma/generated/prisma/client';
import type { chat_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { NotificationInput, notify } from 'src/notification/notify';
import { dismissCancelledReplacementBonuses } from 'src/schedule/replacement-bonus';
import {
  ACTIVE_APPLICATION_STATES,
  ENGAGED_ASSIGNMENT_STATUSES,
} from 'src/task/task-view';
import { ChatAccessService, type ChatRoomContext } from './chat-access.service';
import {
  ModerationRuleError,
  TEAM,
  canExclude,
  cleanText,
  outranks,
} from './chat-moderation-rules';
import { ChatMessageService } from './chat-message.service';
import { ChatRealtimeService } from './chat-realtime.service';
import { ChatService, type PublicIdentity } from './chat.service';

type Tx = Prisma.TransactionClient;

export const RC = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 30_000,
};

/** Auteur d'une action de modération : rôle événementiel, ou administration (signalement). */
export interface Actor {
  id: number;
  role: chat_role | 'admin';
}

/** Résultat d'un retrait : effets à appliquer après validation (disque, diffusion). */
export interface RemovalResult {
  moderationId: number;
  eventId: number;
  roomId: number;
  messageId: number | null;
  fileKeys: string[];
}

/** Copie isolée d'un fichier préparée hors transaction (zone `evidence`). */
export interface EvidenceFile {
  attachmentId: number;
  key: string;
}

const fail = {
  bad: (message: string, code: string) =>
    new BadRequestException({ statusCode: 400, message, code }),
  forbidden: (message: string, code: string) =>
    new ForbiddenException({ statusCode: 403, message, code }),
  conflict: (message: string, code: string) =>
    new ConflictException({ statusCode: 409, message, code }),
  notFound: (message: string, code: string) =>
    new NotFoundException({ statusCode: 404, message, code }),
};

export const hierarchyError = () =>
  fail.forbidden(
    'Action impossible : ce participant est protégé par la hiérarchie de l’événement.',
    'MODERATION_HIERARCHY',
  );

export function ruleText(
  raw: unknown,
  min: number,
  max: number,
  field?: string,
) {
  try {
    return cleanText(raw, min, max, field);
  } catch (e) {
    if (e instanceof ModerationRuleError) throw fail.bad(e.message, e.code);
    throw e;
  }
}

const decisionLink = (id: number) => `/moderation?decision=${id}`;
const eventLabel = (name: string | null) => (name ?? 'Événement').slice(0, 80);

/**
 * Modération événementielle du chat (lot 7h, règle 11) : retrait motivé de messages et de
 * fichiers, avertissements privés, exclusion d'un bénévole par le principal. Chaque action est
 * écrite dans `chat_moderation` (ajout seul) et notifiée à la personne concernée (interne +
 * e-mail sans contenu). Les contenus retirés sont d'abord copiés comme preuves isolées
 * (`chat_evidence`) : restauration possible par l'administration, contestation documentée.
 * Les fonctions `apply*` sont partagées avec le traitement des signalements (équipe, admin).
 */
@Injectable()
export class ChatModerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly realtime: ChatRealtimeService,
    private readonly storage: FileStorageService,
    private readonly chat: ChatService,
    private readonly messages: ChatMessageService,
  ) {}

  // ── Actions de l'équipe ──

  async removeMessage(messageId: number, user: AuthUser, rawReason: unknown) {
    const reason = ruleText(rawReason, 3, 500);
    const head = await this.messageHead(messageId);
    const files = await this.copyToEvidence(head.attachmentIds);
    const result = await this.prisma
      .$transaction(async (tx) => {
        const c = await this.teamContext(tx, head.eventId, user);
        return this.applyRemoveMessage(tx, {
          messageId,
          actor: { id: user.userId, role: c.access.role! },
          reason,
          files,
          context: c,
        });
      }, RC)
      .catch(async (e) => {
        await this.dropEvidenceFiles(files);
        throw e;
      });
    await this.afterRemoval(result);
    return result;
  }

  async removeAttachment(
    attachmentId: number,
    user: AuthUser,
    rawReason: unknown,
  ) {
    const reason = ruleText(rawReason, 3, 500);
    const row = await this.prisma.chat_attachment.findUnique({
      where: { id: attachmentId },
      select: { room: { select: { event_id: true } } },
    });
    if (!row)
      throw fail.notFound('Fichier introuvable.', 'ATTACHMENT_NOT_FOUND');
    const files = await this.copyToEvidence([attachmentId]);
    const result = await this.prisma
      .$transaction(async (tx) => {
        const c = await this.teamContext(tx, row.room.event_id, user);
        return this.applyRemoveAttachment(tx, {
          attachmentId,
          actor: { id: user.userId, role: c.access.role! },
          reason,
          files,
          context: c,
        });
      }, RC)
      .catch(async (e) => {
        await this.dropEvidenceFiles(files);
        throw e;
      });
    await this.afterRemoval(result);
    return { id: attachmentId, status: 'removed' as const };
  }

  async warn(
    roomId: number,
    user: AuthUser,
    input: { userId: unknown; reason: unknown; messageId?: unknown },
  ) {
    const reason = ruleText(input.reason, 3, 500);
    const targetId = Number(input.userId);
    if (!Number.isInteger(targetId))
      throw fail.bad('Participant invalide.', 'INVALID_TARGET');
    const messageId =
      input.messageId === undefined || input.messageId === null
        ? null
        : Number(input.messageId);
    const room = await this.roomHead(roomId);
    const id = await this.prisma.$transaction(async (tx) => {
      const c = await this.teamContext(tx, room.event_id, user);
      return this.applyWarning(tx, {
        eventId: room.event_id,
        roomId,
        actor: { id: user.userId, role: c.access.role! },
        targetId,
        reason,
        messageId: Number.isInteger(messageId) ? messageId : null,
        context: c,
      });
    }, RC);
    return (await this.views([id]))[0];
  }

  /** Historique de modération du salon (équipe habilitée). */
  async log(roomId: number, user: AuthUser, cursor?: number, limit = 30) {
    const room = await this.roomHead(roomId);
    const c = await this.access.forEvent(room.event_id, user.userId);
    if (!c.access.permissions.moderate)
      throw fail.forbidden(
        'Réservé à l’équipe de l’événement.',
        'MODERATION_FORBIDDEN',
      );
    const take = Math.min(Math.max(limit, 1), 100);
    const rows = await this.prisma.chat_moderation.findMany({
      where: {
        event_id: room.event_id,
        ...(cursor ? { id: { lt: cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: { id: true },
    });
    const page = rows.slice(0, take).map((r) => r.id);
    return {
      items: await this.views(page),
      nextCursor: rows.length > take ? page[page.length - 1] : null,
    };
  }

  /** Décisions concernant le compte connecté (avertissements, retraits, exclusions). */
  async mine(user: AuthUser, cursor?: number, limit = 20) {
    const take = Math.min(Math.max(limit, 1), 50);
    const rows = await this.prisma.chat_moderation.findMany({
      where: {
        target_user_id: user.userId,
        kind: {
          in: [
            'message_removed',
            'attachment_removed',
            'warning',
            'exclusion',
            'exclusion_lifted',
            'message_restored',
            'attachment_restored',
          ],
        },
        ...(cursor ? { id: { lt: cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: {
        id: true,
        kind: true,
        reason: true,
        created_at: true,
        actor_role: true,
        exclusion_id: true,
        event_id: true,
      },
    });
    const page = rows.slice(0, take);
    const [events, exclusions, contests] = await Promise.all([
      this.prisma.event.findMany({
        where: { id: { in: [...new Set(page.map((r) => r.event_id))] } },
        select: { id: true, name: true },
      }),
      this.prisma.event_exclusion.findMany({
        where: {
          id: {
            in: page.flatMap((r) => (r.exclusion_id ? [r.exclusion_id] : [])),
          },
        },
        select: { id: true, active_user_id: true },
      }),
      this.prisma.chat_report.findMany({
        where: {
          reporter_id: user.userId,
          target_type: 'moderation',
          moderation_id: { in: page.map((r) => r.id) },
        },
        orderBy: { id: 'desc' },
        select: { id: true, moderation_id: true, status: true },
      }),
    ]);
    const name = new Map(events.map((e) => [e.id, e.name]));
    const excl = new Map(
      exclusions.map((x) => [x.id, x.active_user_id !== null]),
    );
    return {
      items: page.map((r) => {
        const contest = contests.find((x) => x.moderation_id === r.id) ?? null;
        const contestableKind =
          r.kind === 'message_removed' ||
          r.kind === 'attachment_removed' ||
          r.kind === 'warning' ||
          (r.kind === 'exclusion' &&
            !!r.exclusion_id &&
            excl.get(r.exclusion_id));
        return {
          id: r.id,
          kind: r.kind,
          reason: r.reason,
          createdAt: r.created_at,
          actorRole: r.actor_role,
          event: { id: r.event_id, name: name.get(r.event_id) ?? null },
          exclusionActive:
            r.exclusion_id !== null
              ? (excl.get(r.exclusion_id) ?? false)
              : null,
          contestable:
            !!contestableKind && r.actor_role !== 'admin' && !contest,
          contestReportId: contest?.id ?? null,
        };
      }),
      nextCursor: rows.length > take ? page[page.length - 1].id : null,
    };
  }

  // ── Exclusion (principal seul) ──

  async exclude(
    eventId: number,
    user: AuthUser,
    input: { userId: unknown; reason: unknown },
  ) {
    const reason = ruleText(input.reason, 3, 500);
    const targetId = Number(input.userId);
    if (!Number.isInteger(targetId))
      throw fail.bad('Participant invalide.', 'INVALID_TARGET');
    const now = new Date();
    let roomId: number | null = null;
    const result = await this.prisma.$transaction(async (tx) => {
      // Verrous : événement (transfert du principal, cycle de vie) → tâches → créneaux → compte
      const ev = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
      if (ev.length === 0)
        throw fail.notFound('Événement introuvable.', 'EVENT_NOT_FOUND');
      const c = await this.access.forEvent(eventId, user.userId, tx, now);
      roomId = c.roomId;
      if (!c.access.permissions.exclude)
        throw fail.forbidden(
          'Seul l’organisateur principal peut exclure un bénévole.',
          'EXCLUSION_FORBIDDEN',
        );
      const members = await this.access.roomMembers(eventId, tx, now);
      const targetRole = members?.roles.get(targetId) ?? null;
      const teamOfEvent = await this.isEventTeam(tx, eventId, targetId);
      if (
        !canExclude(
          c.access.role,
          user.userId,
          targetId,
          teamOfEvent || (!!targetRole && TEAM.includes(targetRole)),
        )
      )
        throw hierarchyError();
      await tx.$queryRaw`
          SELECT id FROM task WHERE event_id = ${eventId} ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`
          SELECT s.id FROM task_slot s JOIN task t ON t.id = s.task_id
          WHERE t.event_id = ${eventId} ORDER BY s.id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${targetId} FOR UPDATE`;
      const related = await tx.task.count({
        where: {
          event_id: eventId,
          OR: [
            { task_assign: { some: { user_id: targetId } } },
            { user_apply_task: { some: { user_id: targetId } } },
          ],
        },
      });
      if (related === 0)
        throw fail.notFound(
          'Ce compte ne participe pas à cet événement.',
          'EXCLUSION_TARGET_NOT_FOUND',
        );
      let exclusion: { id: number };
      try {
        exclusion = await tx.event_exclusion.create({
          data: {
            event_id: eventId,
            user_id: targetId,
            active_user_id: targetId,
            excluded_by_id: user.userId,
            reason,
            created_at: now,
          },
          select: { id: true },
        });
      } catch (e) {
        if (
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        )
          throw fail.conflict(
            'Ce bénévole est déjà exclu.',
            'ALREADY_EXCLUDED',
          );
        throw e;
      }
      // Affectations RESTANTES (créneau non terminé) annulées, places libérées ; missions
      // terminées, présences et faits historiques conservés. Aucune pénalité de karma.
      const cancelReason = 'Exclusion de l’événement par l’organisateur';
      const remaining = await tx.task_assign.findMany({
        where: {
          user_id: targetId,
          task: { event_id: eventId },
          status: { in: ENGAGED_ASSIGNMENT_STATUSES },
          slot: { end: { gt: now } },
        },
        select: { id: true },
      });
      const ids = remaining.map((a) => a.id);
      if (ids.length) {
        await tx.task_assign.updateMany({
          where: { id: { in: ids } },
          data: {
            status: 'cancelled',
            active_slot_id: null,
            cancelled_at: now,
            cancel_reason: cancelReason,
          },
        });
        await dismissCancelledReplacementBonuses(
          tx,
          { id: { in: ids } },
          now,
          cancelReason,
        );
        await tx.assignment_reconfirmation.updateMany({
          where: { assignment_id: { in: ids }, status: 'pending' },
          data: { status: 'cancelled', response_note: cancelReason },
        });
      }
      const apps = await tx.user_apply_task.findMany({
        where: {
          user_id: targetId,
          task: { event_id: eventId },
          state: { in: ACTIVE_APPLICATION_STATES },
        },
        select: { id: true },
      });
      if (apps.length) {
        await tx.waitlist_offer.updateMany({
          where: {
            application_id: { in: apps.map((a) => a.id) },
            status: 'pending',
          },
          data: { status: 'cancelled', responded_at: now },
        });
        await tx.user_apply_task.updateMany({
          where: { id: { in: apps.map((a) => a.id) } },
          data: { state: 'cancelled', active_slot_id: null },
        });
      }
      await tx.event_exclusion.update({
        where: { id: exclusion.id },
        data: { cancelled_assignments: ids.length },
      });
      const mod = await tx.chat_moderation.create({
        data: {
          event_id: eventId,
          room_id: c.roomId,
          kind: 'exclusion',
          actor_id: user.userId,
          actor_role: 'principal',
          target_user_id: targetId,
          exclusion_id: exclusion.id,
          reason,
          created_at: now,
        },
        select: { id: true },
      });
      await notify(
        tx,
        [
          {
            userId: targetId,
            kind: 'chat_exclusion',
            title: 'Exclusion d’un événement',
            body: `Vous avez été exclu de l’événement « ${eventLabel(c.event.name)} » par son organisateur principal. Le motif et le recours sont consultables en ligne.`,
            link: decisionLink(mod.id),
            resourceType: 'chat_moderation',
            resourceId: mod.id,
            eventId,
            dedupeKey: `chat-moderation:${mod.id}`,
            email: true,
          },
        ],
        user.userId,
      );
      return { exclusionId: exclusion.id, cancelled: ids.length };
    }, RC);
    if (roomId !== null) this.realtime.revokeUserFromRoom(targetId, roomId);
    this.realtime.toUser(targetId, 'notifications:changed', {});
    return {
      exclusion: (await this.exclusionViews(eventId, [result.exclusionId]))[0],
      cancelledAssignments: result.cancelled,
    };
  }

  async exclusions(eventId: number, user: AuthUser) {
    const c = await this.access.forEvent(eventId, user.userId);
    if (!c.access.permissions.moderate)
      throw fail.forbidden(
        'Réservé à l’équipe de l’événement.',
        'MODERATION_FORBIDDEN',
      );
    return this.exclusionViews(eventId);
  }

  // ── Fonctions partagées (équipe, signalements, administration) ──

  async applyRemoveMessage(
    tx: Tx,
    input: {
      messageId: number;
      actor: Actor;
      reason: string;
      files: EvidenceFile[];
      reportId?: number | null;
      context?: ChatRoomContext;
    },
  ): Promise<RemovalResult> {
    const locked = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM chat_message WHERE id = ${input.messageId} FOR UPDATE`;
    if (locked.length === 0)
      throw fail.notFound('Message introuvable.', 'CHAT_MESSAGE_NOT_FOUND');
    const m = await tx.chat_message.findUniqueOrThrow({
      where: { id: input.messageId },
      select: {
        id: true,
        room_id: true,
        author_id: true,
        author_role: true,
        kind: true,
        title: true,
        body: true,
        created_at: true,
        deleted_at: true,
        removed_at: true,
        room: { select: { event_id: true, event: { select: { name: true } } } },
      },
    });
    if (m.deleted_at || m.removed_at)
      throw fail.conflict('Ce contenu n’est plus disponible.', 'CONTENT_GONE');
    if (input.context) {
      const members = await this.access.roomMembers(m.room.event_id, tx);
      const current = m.author_id ? members?.roles.get(m.author_id) : null;
      if (
        input.actor.role === 'admin' ||
        !outranks(
          input.actor.role,
          input.actor.id,
          m.author_id,
          current,
          m.author_role,
        )
      )
        throw hierarchyError();
    }
    const now = new Date();
    const mod = await tx.chat_moderation.create({
      data: {
        event_id: m.room.event_id,
        room_id: m.room_id,
        kind: 'message_removed',
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        target_user_id: m.author_id,
        message_id: m.id,
        report_id: input.reportId ?? null,
        reason: input.reason,
        created_at: now,
      },
      select: { id: true },
    });
    // Preuve : texte figé (une seule copie par dossier), fichiers copiés hors transaction
    const existing = input.reportId
      ? await tx.chat_evidence.findFirst({
          where: {
            report_id: input.reportId,
            message_id: m.id,
            attachment_id: null,
          },
          select: { id: true },
        })
      : null;
    if (existing)
      await tx.chat_evidence.update({
        where: { id: existing.id },
        data: { moderation_id: mod.id },
      });
    else
      await tx.chat_evidence.create({
        data: {
          event_id: m.room.event_id,
          message_id: m.id,
          body: m.body,
          title: m.title,
          author_id: m.author_id,
          author_role: m.author_role,
          message_created_at: m.created_at,
          reason: 'moderation_removal',
          report_id: input.reportId ?? null,
          moderation_id: mod.id,
        },
      });
    const fileKeys = await this.removeMessageFiles(tx, m.id, input.files, {
      eventId: m.room.event_id,
      reportId: input.reportId ?? null,
      moderationId: mod.id,
      authorRole: m.author_role,
    });
    await tx.chat_message.update({
      where: { id: m.id },
      data: {
        body: null,
        title: null,
        mentions: Prisma.DbNull,
        removed_at: now,
        removed_by_id: input.actor.id,
        removal_reason: input.reason.slice(0, 255),
        version: { increment: 1 },
      },
    });
    await tx.chat_pin.deleteMany({ where: { message_id: m.id } });
    await tx.chat_reaction.deleteMany({ where: { message_id: m.id } });
    if (m.author_id !== null)
      await this.notifyTarget(tx, input.actor.id, {
        userId: m.author_id,
        kind: 'chat_content_removed',
        title: m.kind === 'announcement' ? 'Annonce retirée' : 'Message retiré',
        body: `Un de vos ${m.kind === 'announcement' ? 'annonces' : 'messages'} de la conversation « ${eventLabel(m.room.event.name)} » a été retiré par la modération.`,
        moderationId: mod.id,
        eventId: m.room.event_id,
      });
    return {
      moderationId: mod.id,
      eventId: m.room.event_id,
      roomId: m.room_id,
      messageId: m.id,
      fileKeys,
    };
  }

  async applyRemoveAttachment(
    tx: Tx,
    input: {
      attachmentId: number;
      actor: Actor;
      reason: string;
      files: EvidenceFile[];
      reportId?: number | null;
      context?: ChatRoomContext;
    },
  ) {
    const locked = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM chat_attachment WHERE id = ${input.attachmentId} FOR UPDATE`;
    if (locked.length === 0)
      throw fail.notFound('Fichier introuvable.', 'ATTACHMENT_NOT_FOUND');
    const a = await tx.chat_attachment.findUniqueOrThrow({
      where: { id: input.attachmentId },
      select: {
        id: true,
        room_id: true,
        message_id: true,
        uploader_id: true,
        uploader_team: true,
        status: true,
        storage_key: true,
        original_name: true,
        room: { select: { event_id: true, event: { select: { name: true } } } },
        message: { select: { author_role: true } },
      },
    });
    if (a.status !== 'available' && a.status !== 'quarantined')
      throw fail.conflict('Ce contenu n’est plus disponible.', 'CONTENT_GONE');
    const frozen: chat_role =
      a.message?.author_role ??
      (a.uploader_team ? 'co_organizer' : 'volunteer');
    if (input.context) {
      const members = await this.access.roomMembers(a.room.event_id, tx);
      const current = a.uploader_id ? members?.roles.get(a.uploader_id) : null;
      if (
        input.actor.role === 'admin' ||
        !outranks(
          input.actor.role,
          input.actor.id,
          a.uploader_id,
          current,
          frozen,
        )
      )
        throw hierarchyError();
    }
    const now = new Date();
    const mod = await tx.chat_moderation.create({
      data: {
        event_id: a.room.event_id,
        room_id: a.room_id,
        kind: 'attachment_removed',
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        target_user_id: a.uploader_id,
        message_id: a.message_id,
        attachment_id: a.id,
        report_id: input.reportId ?? null,
        reason: input.reason,
        created_at: now,
      },
      select: { id: true },
    });
    await this.attachEvidence(tx, a.id, input.files, {
      eventId: a.room.event_id,
      reportId: input.reportId ?? null,
      moderationId: mod.id,
      authorRole: frozen,
    });
    await tx.chat_attachment.update({
      where: { id: a.id },
      data: { status: 'deleted', deleted_at: now },
    });
    if (a.uploader_id !== null)
      await this.notifyTarget(tx, input.actor.id, {
        userId: a.uploader_id,
        kind: 'chat_content_removed',
        title: 'Fichier retiré',
        body: `Un de vos fichiers de la conversation « ${eventLabel(a.room.event.name)} » a été retiré par la modération.`,
        moderationId: mod.id,
        eventId: a.room.event_id,
      });
    return {
      moderationId: mod.id,
      eventId: a.room.event_id,
      roomId: a.room_id,
      messageId: a.message_id,
      fileKeys: [a.storage_key],
    };
  }

  async applyWarning(
    tx: Tx,
    input: {
      eventId: number;
      roomId: number | null;
      actor: Actor;
      targetId: number;
      reason: string;
      messageId?: number | null;
      reportId?: number | null;
      context?: ChatRoomContext;
    },
  ) {
    const event = await tx.event.findUniqueOrThrow({
      where: { id: input.eventId },
      select: { name: true },
    });
    if (input.context) {
      const members = await this.access.roomMembers(input.eventId, tx);
      const current = members?.roles.get(input.targetId) ?? null;
      if (!current)
        throw fail.notFound(
          'Ce compte ne participe pas à cette conversation.',
          'WARNING_TARGET_NOT_FOUND',
        );
      if (
        input.actor.role === 'admin' ||
        !outranks(input.actor.role, input.actor.id, input.targetId, current)
      )
        throw hierarchyError();
    }
    let messageId: number | null = null;
    if (input.messageId) {
      const m = await tx.chat_message.findFirst({
        where: { id: input.messageId, room: { event_id: input.eventId } },
        select: { id: true },
      });
      messageId = m?.id ?? null;
    }
    const mod = await tx.chat_moderation.create({
      data: {
        event_id: input.eventId,
        room_id: input.roomId,
        kind: 'warning',
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        target_user_id: input.targetId,
        message_id: messageId,
        report_id: input.reportId ?? null,
        reason: input.reason,
      },
      select: { id: true },
    });
    await this.notifyTarget(tx, input.actor.id, {
      userId: input.targetId,
      kind: 'chat_warning',
      title: 'Avertissement',
      body:
        input.actor.role === 'admin'
          ? `L’administration vous adresse un avertissement concernant l’événement « ${eventLabel(event.name)} ».`
          : `L’équipe de l’événement « ${eventLabel(event.name)} » vous adresse un avertissement.`,
      moderationId: mod.id,
      eventId: input.eventId,
    });
    return mod.id;
  }

  /** Restauration d'un message retiré (administration) à partir de la preuve conservée. */
  async applyRestoreMessage(
    tx: Tx,
    input: {
      moderationId: number;
      actor: Actor;
      reason: string;
      reportId: number;
    },
  ) {
    const mod = await tx.chat_moderation.findUniqueOrThrow({
      where: { id: input.moderationId },
      select: {
        message_id: true,
        event_id: true,
        room_id: true,
        target_user_id: true,
      },
    });
    const evidence = await tx.chat_evidence.findFirst({
      where: { moderation_id: input.moderationId, attachment_id: null },
      select: { body: true, title: true },
    });
    if (!mod.message_id || !evidence)
      throw fail.conflict('Contenu non restaurable.', 'RESTORE_UNAVAILABLE');
    await tx.$queryRaw`SELECT id FROM chat_message WHERE id = ${mod.message_id} FOR UPDATE`;
    const m = await tx.chat_message.findUnique({
      where: { id: mod.message_id },
      select: { removed_at: true, deleted_at: true },
    });
    if (!m || !m.removed_at || m.deleted_at)
      throw fail.conflict('Contenu non restaurable.', 'RESTORE_UNAVAILABLE');
    await tx.chat_message.update({
      where: { id: mod.message_id },
      data: {
        body: evidence.body,
        title: evidence.title,
        removed_at: null,
        removed_by_id: null,
        removal_reason: null,
        version: { increment: 1 },
      },
    });
    const restored = await tx.chat_moderation.create({
      data: {
        event_id: mod.event_id,
        room_id: mod.room_id,
        kind: 'message_restored',
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        target_user_id: mod.target_user_id,
        message_id: mod.message_id,
        report_id: input.reportId,
        reason: input.reason,
      },
      select: { id: true },
    });
    if (mod.target_user_id)
      await this.notifyTarget(tx, input.actor.id, {
        userId: mod.target_user_id,
        kind: 'chat_content_removed',
        title: 'Contenu rétabli',
        body: 'Après examen, l’administration a rétabli votre contenu retiré.',
        moderationId: restored.id,
        eventId: mod.event_id,
      });
    return {
      eventId: mod.event_id,
      roomId: mod.room_id,
      messageId: mod.message_id,
    };
  }

  /** Restauration d'un fichier retiré : la copie disque est faite AVANT par `restoreFileCopy`. */
  async applyRestoreAttachment(
    tx: Tx,
    input: {
      moderationId: number;
      actor: Actor;
      reason: string;
      reportId: number;
    },
  ) {
    const mod = await tx.chat_moderation.findUniqueOrThrow({
      where: { id: input.moderationId },
      select: {
        attachment_id: true,
        message_id: true,
        event_id: true,
        room_id: true,
        target_user_id: true,
      },
    });
    if (!mod.attachment_id)
      throw fail.conflict('Contenu non restaurable.', 'RESTORE_UNAVAILABLE');
    await tx.$queryRaw`SELECT id FROM chat_attachment WHERE id = ${mod.attachment_id} FOR UPDATE`;
    const a = await tx.chat_attachment.findUnique({
      where: { id: mod.attachment_id },
      select: {
        status: true,
        message: { select: { deleted_at: true, removed_at: true } },
      },
    });
    if (
      !a ||
      a.status !== 'deleted' ||
      a.message?.deleted_at ||
      a.message?.removed_at
    )
      throw fail.conflict('Contenu non restaurable.', 'RESTORE_UNAVAILABLE');
    await tx.chat_attachment.update({
      where: { id: mod.attachment_id },
      data: { status: 'available', deleted_at: null },
    });
    const restored = await tx.chat_moderation.create({
      data: {
        event_id: mod.event_id,
        room_id: mod.room_id,
        kind: 'attachment_restored',
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        target_user_id: mod.target_user_id,
        message_id: mod.message_id,
        attachment_id: mod.attachment_id,
        report_id: input.reportId,
        reason: input.reason,
      },
      select: { id: true },
    });
    if (mod.target_user_id)
      await this.notifyTarget(tx, input.actor.id, {
        userId: mod.target_user_id,
        kind: 'chat_content_removed',
        title: 'Fichier rétabli',
        body: 'Après examen, l’administration a rétabli votre fichier retiré.',
        moderationId: restored.id,
        eventId: mod.event_id,
      });
    return {
      eventId: mod.event_id,
      roomId: mod.room_id,
      messageId: mod.message_id,
    };
  }

  /** Copie disque preuve → zone `files` sous la clé d'origine (avant la transaction). */
  async restoreFileCopy(moderationId: number) {
    const ev = await this.prisma.chat_evidence.findFirst({
      where: {
        moderation_id: moderationId,
        attachment_id: { not: null },
        storage_key: { not: null },
      },
      select: { storage_key: true, attachment_id: true },
    });
    if (!ev?.storage_key || !ev.attachment_id) return false;
    const a = await this.prisma.chat_attachment.findUnique({
      where: { id: ev.attachment_id },
      select: { storage_key: true },
    });
    if (!a || !(await this.storage.exists('evidence', ev.storage_key)))
      return false;
    await this.storage.copy('evidence', 'files', ev.storage_key, a.storage_key);
    return true;
  }

  /** Levée d'une exclusion (administration). Aucune affectation rétablie automatiquement. */
  async applyLiftExclusion(
    tx: Tx,
    input: {
      exclusionId: number;
      actor: Actor;
      reason: string;
      reportId: number;
    },
  ) {
    const x = await tx.event_exclusion.findUniqueOrThrow({
      where: { id: input.exclusionId },
      select: {
        id: true,
        event_id: true,
        user_id: true,
        active_user_id: true,
        event: { select: { name: true, chat_room: { select: { id: true } } } },
      },
    });
    if (x.active_user_id === null)
      throw fail.conflict(
        'Cette exclusion n’est plus en vigueur.',
        'EXCLUSION_NOT_ACTIVE',
      );
    await tx.event_exclusion.update({
      where: { id: x.id },
      data: {
        active_user_id: null,
        lifted_at: new Date(),
        lifted_by_id: input.actor.id,
        lift_reason: input.reason,
        lift_report_id: input.reportId,
      },
    });
    const mod = await tx.chat_moderation.create({
      data: {
        event_id: x.event_id,
        room_id: x.event.chat_room?.id ?? null,
        kind: 'exclusion_lifted',
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        target_user_id: x.user_id,
        exclusion_id: x.id,
        report_id: input.reportId,
        reason: input.reason,
      },
      select: { id: true },
    });
    await this.notifyTarget(tx, input.actor.id, {
      userId: x.user_id,
      kind: 'chat_exclusion',
      title: 'Exclusion levée',
      body: `L’administration a levé votre exclusion de l’événement « ${eventLabel(x.event.name)} ». Vos anciennes places ne sont pas rétablies automatiquement : vous pouvez à nouveau candidater.`,
      moderationId: mod.id,
      eventId: x.event_id,
    });
  }

  /** Copie des fichiers disponibles comme preuves isolées (hors transaction). */
  async copyToEvidence(attachmentIds: number[]): Promise<EvidenceFile[]> {
    if (attachmentIds.length === 0) return [];
    const rows = await this.prisma.chat_attachment.findMany({
      where: { id: { in: attachmentIds }, status: 'available' },
      select: { id: true, storage_key: true },
    });
    const out: EvidenceFile[] = [];
    for (const r of rows) {
      const key = this.storage.newKey();
      try {
        await this.storage.copy('files', 'evidence', r.storage_key, key);
        out.push({ attachmentId: r.id, key });
      } catch {
        // Fichier absent du disque : preuve textuelle seule
      }
    }
    return out;
  }

  async dropEvidenceFiles(files: EvidenceFile[]) {
    for (const f of files)
      await this.storage.remove('evidence', f.key).catch(() => undefined);
  }

  /** Lignes de preuve d'un fichier (copie déjà faite) dans la transaction. */
  async attachEvidence(
    tx: Tx,
    attachmentId: number,
    files: EvidenceFile[],
    ctx: {
      eventId: number;
      reportId: number | null;
      moderationId: number | null;
      authorRole: chat_role | null;
    },
  ) {
    const file = files.find((f) => f.attachmentId === attachmentId);
    if (ctx.reportId && ctx.moderationId) {
      const existing = await tx.chat_evidence.findFirst({
        where: { report_id: ctx.reportId, attachment_id: attachmentId },
        select: { id: true },
      });
      if (existing) {
        await tx.chat_evidence.update({
          where: { id: existing.id },
          data: { moderation_id: ctx.moderationId },
        });
        if (file)
          await this.storage
            .remove('evidence', file.key)
            .catch(() => undefined);
        return;
      }
    }
    const a = await tx.chat_attachment.findUniqueOrThrow({
      where: { id: attachmentId },
      select: {
        message_id: true,
        uploader_id: true,
        sha256: true,
        mime: true,
        size_bytes: true,
        original_name: true,
        created_at: true,
      },
    });
    await tx.chat_attachment.update({
      where: { id: attachmentId },
      data: { evidence_hold: true },
    });
    await tx.chat_evidence.create({
      data: {
        event_id: ctx.eventId,
        message_id: a.message_id,
        attachment_id: attachmentId,
        storage_key: file?.key ?? null,
        sha256: a.sha256,
        mime: a.mime,
        size_bytes: a.size_bytes,
        original_name: a.original_name,
        author_id: a.uploader_id,
        author_role: ctx.authorRole,
        message_created_at: a.created_at,
        reason: ctx.moderationId ? 'moderation_removal' : 'report',
        report_id: ctx.reportId,
        moderation_id: ctx.moderationId,
      },
    });
  }

  // ── Interne ──

  private async removeMessageFiles(
    tx: Tx,
    messageId: number,
    files: EvidenceFile[],
    ctx: {
      eventId: number;
      reportId: number | null;
      moderationId: number;
      authorRole: chat_role;
    },
  ) {
    const rows = await tx.chat_attachment.findMany({
      where: {
        message_id: messageId,
        status: { in: ['reserved', 'quarantined', 'available'] },
      },
      select: { id: true, storage_key: true, status: true },
    });
    for (const r of rows)
      if (r.status === 'available')
        await this.attachEvidence(tx, r.id, files, ctx);
    if (rows.length)
      await tx.chat_attachment.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { status: 'deleted', deleted_at: new Date() },
      });
    return rows.map((r) => r.storage_key);
  }

  /** Après validation : disque (zone publique seulement) puis diffusion. */
  async afterRemoval(r: {
    eventId: number;
    roomId: number;
    messageId: number | null;
    fileKeys: string[];
  }) {
    for (const key of r.fileKeys) {
      await this.storage.remove('files', key).catch(() => undefined);
      await this.storage.remove('quarantine', key).catch(() => undefined);
    }
    if (r.messageId)
      await this.broadcastMessage(r.eventId, r.roomId, r.messageId);
  }

  async broadcastMessage(_eventId: number, _roomId: number, messageId: number) {
    await this.messages.broadcastMessage(messageId);
  }

  private async notifyTarget(
    tx: Tx,
    actorId: number,
    n: {
      userId: number;
      kind: 'chat_content_removed' | 'chat_warning' | 'chat_exclusion';
      title: string;
      body: string;
      moderationId: number;
      eventId: number;
    },
  ) {
    const item: NotificationInput = {
      userId: n.userId,
      kind: n.kind,
      title: n.title,
      body: n.body,
      link: decisionLink(n.moderationId),
      resourceType: 'chat_moderation',
      resourceId: n.moderationId,
      eventId: n.eventId,
      dedupeKey: `chat-moderation:${n.moderationId}`,
      email: true,
    };
    await notify(tx, [item], actorId);
  }

  private async teamContext(tx: Tx, eventId: number, user: AuthUser) {
    const c = await this.access.forEvent(eventId, user.userId, tx);
    if (!c.access.permissions.moderate || !c.access.role)
      throw fail.forbidden(
        'Réservé à l’équipe de l’événement.',
        'MODERATION_FORBIDDEN',
      );
    return c;
  }

  private async isEventTeam(tx: Tx, eventId: number, userId: number) {
    const e = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: {
        principal_organizer_id: true,
        organization: { select: { user_id: true, id: true } },
      },
    });
    if (
      e.principal_organizer_id === userId ||
      e.organization?.user_id === userId
    )
      return true;
    const [manager, co] = await Promise.all([
      e.organization
        ? tx.organization_manager.findFirst({
            where: { organization_id: e.organization.id, user_id: userId },
            select: { user_id: true },
          })
        : null,
      tx.event_co_organizer.findFirst({
        where: { event_id: eventId, active_user_id: userId },
        select: { id: true },
      }),
    ]);
    return !!manager || !!co;
  }

  private async messageHead(messageId: number) {
    const m = await this.prisma.chat_message.findUnique({
      where: { id: messageId },
      select: {
        room: { select: { event_id: true } },
        attachments: { select: { id: true } },
      },
    });
    if (!m)
      throw fail.notFound('Message introuvable.', 'CHAT_MESSAGE_NOT_FOUND');
    return {
      eventId: m.room.event_id,
      attachmentIds: m.attachments.map((a) => a.id),
    };
  }

  private async roomHead(roomId: number) {
    const room = await this.prisma.chat_room.findUnique({
      where: { id: roomId },
      select: { event_id: true },
    });
    if (!room) throw fail.notFound('Salon introuvable', 'CHAT_ROOM_NOT_FOUND');
    return room;
  }

  async views(ids: number[]) {
    if (ids.length === 0) return [];
    const rows = await this.prisma.chat_moderation.findMany({
      where: { id: { in: ids } },
      orderBy: { id: 'desc' },
    });
    const who = await this.identityMap(
      rows.flatMap((r) => [r.actor_id, r.target_user_id]),
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      reason: r.reason,
      createdAt: r.created_at,
      actor: r.actor_id ? (who.get(r.actor_id) ?? null) : null,
      actorRole: r.actor_role,
      target: r.target_user_id ? (who.get(r.target_user_id) ?? null) : null,
      messageId: r.message_id,
      attachmentId: r.attachment_id,
    }));
  }

  private async exclusionViews(eventId: number, ids?: number[]) {
    const rows = await this.prisma.event_exclusion.findMany({
      where: { event_id: eventId, ...(ids ? { id: { in: ids } } : {}) },
      orderBy: { id: 'desc' },
    });
    const who = await this.identityMap(rows.map((r) => r.user_id));
    return rows.map((r) => ({
      id: r.id,
      user: who.get(r.user_id) ?? null,
      reason: r.reason,
      createdAt: r.created_at,
      active: r.active_user_id !== null,
      liftedAt: r.lifted_at,
      cancelledAssignments: r.cancelled_assignments,
    }));
  }

  async identityMap(ids: (number | null)[]) {
    const list = [...new Set(ids.filter((x): x is number => x !== null))];
    const identities = await this.chat.identities(list);
    return new Map<number, PublicIdentity>(
      identities.map((i) => [i.userId, i]),
    );
  }
}
