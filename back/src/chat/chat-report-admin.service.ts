import { Injectable } from '@nestjs/common';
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
  type RemovalResult,
} from './chat-moderation.service';
import { ChatRealtimeService } from './chat-realtime.service';
import {
  ChatReportService,
  fail,
  suspendAccount,
  type DecisionInput,
} from './chat-report.service';

/**
 * Administration des signalements du chat (lot 7i) : file des dossiers transmis, dossier
 * complet (déclarant compris), preuves, décisions (retrait, restauration, avertissement, levée
 * d'exclusion, suspension) et levée de suspension. Chaque consultation et décision est
 * journalisée dans `admin_action_log`. Les primitives de décision communes à l'équipe
 * (retrait, clôture du dossier) restent dans ChatReportService.
 */
@Injectable()
export class ChatReportAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly moderation: ChatModerationService,
    private readonly realtime: ChatRealtimeService,
    private readonly storage: FileStorageService,
    private readonly reports: ChatReportService,
  ) {}

  // ── Administration ──

  async adminSummary() {
    return {
      open: await this.prisma.chat_report.count({
        where: { route: 'admin', status: 'open' },
      }),
    };
  }

  async adminList(status = 'open', page = 1, pageSize = 20) {
    const size = Math.min(Math.max(pageSize, 1), 100);
    const p = Math.max(page, 1);
    const where: Prisma.chat_reportWhereInput = {
      route: 'admin',
      ...(status === 'all'
        ? {}
        : {
            status: (['open', 'upheld', 'rejected'].includes(status)
              ? status
              : 'open') as 'open',
          }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.chat_report.findMany({
        where,
        orderBy: { id: status === 'open' ? 'asc' : 'desc' },
        skip: (p - 1) * size,
        take: size,
        include: { event: { select: { name: true } } },
      }),
      this.prisma.chat_report.count({ where }),
    ]);
    return {
      items: rows.map((r) => this.adminRow(r)),
      total,
      page: p,
      pageSize: size,
    };
  }

  async adminDetail(id: number, admin: AuthUser) {
    const view = await this.adminView(id);
    await this.log(admin.userId, id, 'view');
    return view;
  }

  async evidenceContent(id: number, evidenceId: number, admin: AuthUser) {
    const ev = await this.prisma.chat_evidence.findFirst({
      where: { id: evidenceId, report_id: id, storage_key: { not: null } },
      select: {
        storage_key: true,
        mime: true,
        original_name: true,
        size_bytes: true,
      },
    });
    if (
      !ev?.storage_key ||
      !(await this.storage.exists('evidence', ev.storage_key))
    )
      throw fail.notFound('Preuve indisponible.', 'EVIDENCE_NOT_FOUND');
    await this.log(admin.userId, id, 'evidence', { evidenceId });
    return {
      name: ev.original_name ?? 'preuve',
      mime: ev.mime ?? 'application/octet-stream',
      size: ev.size_bytes ?? undefined,
      stream: this.storage.stream('evidence', ev.storage_key),
    };
  }

  async adminDecide(id: number, admin: AuthUser, input: DecisionInput) {
    const decision = this.reports.decisionOf(input);
    const note = ruleText(input.note, 3, 1000, 'Note');
    const wants = {
      remove: input.remove === true,
      restore: input.restore === true,
      warn: input.warn === true,
      liftExclusion: input.liftExclusion === true,
      suspend: input.suspend === true,
    };
    if (decision === 'rejected' && Object.values(wants).some(Boolean))
      throw fail.bad(
        'Un signalement rejeté n’entraîne aucune action.',
        'INVALID_DECISION',
      );
    const allowed = (await this.adminView(id)).actions;
    for (const [k, v] of Object.entries(wants))
      if (v && !allowed[k as keyof typeof allowed])
        throw fail.conflict(
          'Action indisponible pour ce dossier.',
          'ACTION_UNAVAILABLE',
        );
    const head = await this.prisma.chat_report.findUniqueOrThrow({
      where: { id },
    });
    const files = wants.remove ? await this.reports.removalFiles(head) : [];
    if (wants.restore && head.moderation_id) {
      const mod = await this.prisma.chat_moderation.findUnique({
        where: { id: head.moderation_id },
        select: { kind: true },
      });
      if (
        mod?.kind === 'attachment_removed' &&
        !(await this.moderation.restoreFileCopy(head.moderation_id))
      )
        throw fail.conflict('Fichier non restaurable.', 'RESTORE_UNAVAILABLE');
    }
    const actor = { id: admin.userId, role: 'admin' as const };
    const effects: {
      removal?: RemovalResult;
      restored?: {
        eventId: number;
        roomId: number | null;
        messageId: number | null;
      };
      suspended?: number;
    } = {};
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM chat_report WHERE id = ${id} FOR UPDATE`;
        const r = await tx.chat_report.findUniqueOrThrow({ where: { id } });
        if (r.route !== 'admin' || r.status !== 'open')
          throw fail.conflict('Ce dossier est déjà traité.', 'REPORT_CLOSED');
        if (wants.remove)
          effects.removal = await this.reports.applyRemoval(
            tx,
            r,
            actor,
            note,
            files,
          );
        if (wants.restore && r.moderation_id) {
          const mod = await tx.chat_moderation.findUniqueOrThrow({
            where: { id: r.moderation_id },
            select: { kind: true },
          });
          effects.restored =
            mod.kind === 'attachment_removed'
              ? await this.moderation.applyRestoreAttachment(tx, {
                  moderationId: r.moderation_id,
                  actor,
                  reason: note,
                  reportId: r.id,
                })
              : await this.moderation.applyRestoreMessage(tx, {
                  moderationId: r.moderation_id,
                  actor,
                  reason: note,
                  reportId: r.id,
                });
        }
        if (wants.liftExclusion && r.moderation_id) {
          const mod = await tx.chat_moderation.findUniqueOrThrow({
            where: { id: r.moderation_id },
            select: { exclusion_id: true },
          });
          if (!mod.exclusion_id)
            throw fail.conflict('Action indisponible.', 'ACTION_UNAVAILABLE');
          await this.moderation.applyLiftExclusion(tx, {
            exclusionId: mod.exclusion_id,
            actor,
            reason: note,
            reportId: r.id,
          });
        }
        if (wants.warn && r.target_user_id)
          await this.moderation.applyWarning(tx, {
            eventId: r.event_id,
            roomId: r.room_id,
            actor,
            targetId: r.target_user_id,
            reason: note,
            messageId: r.message_id,
            reportId: r.id,
          });
        if (wants.suspend && r.target_user_id) {
          await suspendAccount(tx, r.target_user_id, note, r.id, admin.userId);
          effects.suspended = r.target_user_id;
        }
        await this.reports.close(
          tx,
          r.id,
          decision,
          note,
          admin.userId,
          'admin',
        );
        await tx.admin_action_log.create({
          data: {
            actor_id: admin.userId,
            entity: 'chat_report',
            entity_key: String(id),
            action: 'decision',
            details: { decision, ...wants },
            created_at: new Date(),
          },
        });
      }, RC);
    } catch (e) {
      await this.moderation.dropEvidenceFiles(files);
      throw e;
    }
    if (effects.removal) await this.moderation.afterRemoval(effects.removal);
    if (effects.restored?.messageId && effects.restored.roomId)
      await this.moderation.broadcastMessage(
        effects.restored.eventId,
        effects.restored.roomId,
        effects.restored.messageId,
      );
    if (effects.suspended) this.realtime.disconnectUser(effects.suspended);
    return this.adminView(id);
  }

  async suspension(userId: number) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { suspended_at: true },
    });
    if (!u) throw fail.notFound('Compte introuvable.', 'USER_NOT_FOUND');
    const s = await this.prisma.account_suspension.findFirst({
      where: { active_user_id: userId },
      select: { reason: true, created_at: true },
    });
    return {
      suspended: !!u.suspended_at,
      since: u.suspended_at,
      reason: s?.reason ?? null,
    };
  }

  async liftSuspension(userId: number, admin: AuthUser, rawReason: unknown) {
    const reason = ruleText(rawReason, 3, 500);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
      const u = await tx.user.findUnique({
        where: { id: userId },
        select: { suspended_at: true },
      });
      if (!u) throw fail.notFound('Compte introuvable.', 'USER_NOT_FOUND');
      if (!u.suspended_at)
        throw fail.conflict('Ce compte n’est pas suspendu.', 'NOT_SUSPENDED');
      const now = new Date();
      await tx.account_suspension.updateMany({
        where: { active_user_id: userId },
        data: {
          active_user_id: null,
          lifted_at: now,
          lifted_by: admin.userId,
          lift_reason: reason,
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { suspended_at: null },
      });
      await tx.admin_action_log.create({
        data: {
          actor_id: admin.userId,
          entity: 'account',
          entity_key: String(userId),
          action: 'suspension_lifted',
          details: { reason },
          created_at: now,
        },
      });
      await notify(
        tx,
        [
          {
            userId,
            kind: 'account_suspension',
            title: 'Suspension levée',
            body: 'L’administration a levé la suspension de votre compte : vous pouvez à nouveau vous connecter.',
            link: '/moderation',
            resourceType: 'account',
            resourceId: userId,
            eventId: null,
            dedupeKey: `account-suspension-lifted:${userId}:${now.getTime()}`,
            email: true,
          },
        ],
        admin.userId,
      );
    }, RC);
    return { userId, suspended: false };
  }

  // ── Interne ──

  private adminRow(r: {
    id: number;
    target_type: chat_report_target;
    reason: chat_report_reason;
    status: string;
    route_reason: string | null;
    created_at: Date;
    decided_at: Date | null;
    event_id: number;
    event: { name: string | null };
  }) {
    return {
      id: r.id,
      targetType: r.target_type,
      reason: r.reason,
      status: r.status,
      routeReason: r.route_reason ?? 'direct',
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      event: { id: r.event_id, name: r.event.name },
    };
  }

  private async adminView(id: number) {
    const r = await this.prisma.chat_report.findUnique({
      where: { id },
      include: { event: { select: { name: true } } },
    });
    if (!r || r.route !== 'admin') throw fail.notFound();
    const [evidence, mod, target] = await Promise.all([
      this.prisma.chat_evidence.findMany({
        where: { report_id: id },
        orderBy: { id: 'asc' },
      }),
      r.moderation_id
        ? this.prisma.chat_moderation.findUnique({
            where: { id: r.moderation_id },
          })
        : null,
      r.target_user_id
        ? this.prisma.user.findUnique({
            where: { id: r.target_user_id },
            select: { suspended_at: true, role: true, deleted_at: true },
          })
        : null,
    ]);
    const exclusion = mod?.exclusion_id
      ? await this.prisma.event_exclusion.findUnique({
          where: { id: mod.exclusion_id },
          select: { id: true, active_user_id: true },
        })
      : null;
    const contextRaw = (evidence.find((e) => Array.isArray(e.context))
      ?.context ?? []) as {
      id: number;
      authorId: number | null;
      authorRole: chat_role;
      body: string | null;
      createdAt: string;
    }[];
    const who = await this.moderation.identityMap([
      r.reporter_id,
      r.target_user_id,
      mod?.actor_id ?? null,
      ...evidence.map((e) => e.author_id),
      ...contextRaw.map((x) => x.authorId),
    ]);
    // Contenu encore présent dans le salon (non purgé, non retiré) : retrait possible
    const room = r.room_id
      ? await this.prisma.chat_room.findUnique({
          where: { id: r.room_id },
          select: { event_id: true },
        })
      : null;
    const members = room ? await this.access.roomMembers(room.event_id) : null;
    const roomAlive = !!members && members.timeline.state !== 'expired';
    const live =
      r.target_type === 'attachment' && r.attachment_id
        ? await this.prisma.chat_attachment.findFirst({
            where: { id: r.attachment_id, status: 'available' },
            select: { id: true },
          })
        : r.message_id && r.target_type !== 'moderation'
          ? await this.prisma.chat_message.findFirst({
              where: { id: r.message_id, deleted_at: null, removed_at: null },
              select: { id: true },
            })
          : null;
    const restorable =
      !!mod &&
      roomAlive &&
      ((mod.kind === 'message_removed' &&
        !!(await this.prisma.chat_message.findFirst({
          where: {
            id: mod.message_id ?? -1,
            removed_at: { not: null },
            deleted_at: null,
          },
          select: { id: true },
        })) &&
        evidence.some(
          (e) => e.moderation_id === mod.id && e.attachment_id === null,
        )) ||
        (mod.kind === 'attachment_removed' &&
          !!(await this.prisma.chat_attachment.findFirst({
            where: { id: mod.attachment_id ?? -1, status: 'deleted' },
            select: { id: true },
          })) &&
          evidence.some((e) => e.moderation_id === mod.id && !!e.storage_key)));
    const open = r.status === 'open';
    const targetUsable = !!target && !target.deleted_at;
    return {
      ...this.adminRow(r),
      details: r.details,
      decisionNote: r.decision_note,
      reporter: r.reporter_id ? (who.get(r.reporter_id) ?? null) : null,
      targetUser:
        r.target_user_id && target
          ? {
              ...(who.get(r.target_user_id) ?? {
                userId: r.target_user_id,
                firstName: null,
                lastInitial: null,
                photo: null,
              }),
              role: r.target_role,
              suspended: !!target.suspended_at,
            }
          : null,
      evidence: evidence.map((e) => ({
        id: e.id,
        kind: e.attachment_id ? ('attachment' as const) : ('message' as const),
        title: e.title,
        body: e.body,
        author: e.author_id ? (who.get(e.author_id) ?? null) : null,
        authorRole: e.author_role,
        createdAt: e.message_created_at,
        attachment: e.attachment_id
          ? {
              name: e.original_name ?? 'fichier',
              mime: e.mime,
              size: e.size_bytes,
              downloadable: !!e.storage_key,
            }
          : null,
      })),
      context: contextRaw.map((x) => ({
        id: x.id,
        author: x.authorId ? (who.get(x.authorId) ?? null) : null,
        authorRole: x.authorRole,
        body: x.body,
        createdAt: x.createdAt,
      })),
      moderation: mod
        ? {
            id: mod.id,
            kind: mod.kind,
            reason: mod.reason,
            createdAt: mod.created_at,
            actorRole: mod.actor_role,
            actor: mod.actor_id ? (who.get(mod.actor_id) ?? null) : null,
          }
        : null,
      exclusion: exclusion
        ? { id: exclusion.id, active: exclusion.active_user_id !== null }
        : null,
      actions: {
        remove: open && roomAlive && !!live,
        restore: open && restorable,
        warn: open && targetUsable,
        liftExclusion: open && !!exclusion && exclusion.active_user_id !== null,
        suspend:
          open &&
          targetUsable &&
          !target.suspended_at &&
          target.role !== 'admin',
      },
    };
  }

  private async log(
    actorId: number,
    reportId: number,
    action: string,
    details?: Prisma.InputJsonValue,
  ) {
    await this.prisma.admin_action_log.create({
      data: {
        actor_id: actorId,
        entity: 'chat_report',
        entity_key: String(reportId),
        action,
        details,
        created_at: new Date(),
      },
    });
  }
}
