import { Injectable, Logger } from '@nestjs/common';
import { event_status } from 'prisma/generated/prisma/enums';
import type { notification_kind } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { ChatAccessService } from './chat-access.service';
import { RC } from './chat-moderation.service';
import { CHAT_EXPIRY_MS } from './chat-rules';

/** Contenus de communication du salon : notifications devenues obsolètes à la purge. */
const ROOM_KINDS: notification_kind[] = [
  'chat_messages',
  'chat_mention',
  'chat_reply',
  'chat_announcement',
  'chat_pinned',
  'chat_expiry_warning',
  'chat_report_received',
  'attachment_rejected',
];
/** Décisions purgées avec le salon quand aucun dossier ne les retient (exclusions conservées). */
const ROOM_DECISIONS = [
  'message_removed',
  'attachment_removed',
  'warning',
  'message_restored',
  'attachment_restored',
] as const;
const BATCH = 500;
const ORPHAN_GRACE_MS = 3600_000;

/**
 * Purge du chat (lot 7i, règle 14) : à l'expiration (fin effective ou annulation + 7 jours),
 * suppression physique des messages, versions, réactions, mentions, épinglages, confirmations,
 * lectures, fichiers, décisions de modération non retenues et notifications devenues obsolètes.
 * L'accès est déjà bloqué par le cycle de vie (`expired`) même si la purge est retardée.
 * Idempotente (rejouable), par lots, un salon en échec n'empêche pas les suivants. Ne touche
 * JAMAIS affectations, présences, karma, badges, évaluations, fiche événement, exclusions ni
 * dossiers de signalement (preuves isolées jusqu'à résolution + 3 mois, `purgeReports`).
 */
@Injectable()
export class ChatPurgeService {
  private readonly logger = new Logger(ChatPurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly storage: FileStorageService,
  ) {}

  async run(now = new Date()) {
    const rooms = await this.purgeExpiredRooms(now);
    const reports = await this.purgeReports(now);
    const evidence = await this.releaseEvidence(now);
    return { rooms, reports, evidence };
  }

  /** Salons expirés ayant encore du contenu (ou jamais purgés). */
  async purgeExpiredRooms(now = new Date()) {
    const cutoff = new Date(now.getTime() - CHAT_EXPIRY_MS);
    const rooms = await this.prisma.chat_room.findMany({
      where: {
        event: {
          OR: [
            { status: event_status.cancelled, cancelled_at: { lte: cutoff } },
            { status: event_status.end, closed_at: { lte: cutoff } },
          ],
        },
        OR: [
          { purged_at: null },
          { messages: { some: {} } },
          { attachments: { some: {} } },
        ],
      },
      select: { id: true, event_id: true },
      take: 50,
    });
    let purged = 0;
    for (const room of rooms) {
      try {
        if (await this.purgeRoom(room.id, room.event_id, now)) purged++;
      } catch {
        this.logger.warn(
          `Purge du salon #${room.id} interrompue (nouvel essai au prochain passage)`,
        );
      }
    }
    return purged;
  }

  /** Purge d'un salon : vérifie l'expiration RELUE, puis supprime par lots. */
  async purgeRoom(roomId: number, eventId: number, now = new Date()) {
    const members = await this.access.roomMembers(eventId, this.prisma, now);
    if (!members || members.timeline.state !== 'expired') return false;

    // Fichiers : lignes puis disque (une erreur disque laisse un orphelin balayé ensuite)
    for (;;) {
      const files = await this.prisma.chat_attachment.findMany({
        where: { room_id: roomId },
        select: { id: true, storage_key: true },
        take: BATCH,
      });
      if (files.length === 0) break;
      await this.prisma.chat_attachment.deleteMany({
        where: { id: { in: files.map((f) => f.id) } },
      });
      for (const f of files)
        await this.storage
          .removeEverywhere(f.storage_key)
          .catch(() => undefined);
    }
    // Messages (cascade : versions, réactions, mentions, épinglages, confirmations)
    for (;;) {
      const ids = (
        await this.prisma.chat_message.findMany({
          where: { room_id: roomId },
          select: { id: true },
          orderBy: { id: 'desc' },
          take: BATCH,
        })
      ).map((m) => m.id);
      if (ids.length === 0) break;
      await this.prisma.$transaction(async (tx) => {
        // Réponses internes au lot : lien rompu avant suppression
        await tx.chat_message.updateMany({
          where: { reply_to_id: { in: ids } },
          data: { reply_to_id: null },
        });
        await tx.chat_message.deleteMany({ where: { id: { in: ids } } });
      }, RC);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat_room WHERE id = ${roomId} FOR UPDATE`;
      await tx.chat_member_state.deleteMany({ where: { room_id: roomId } });
      // Décisions sans dossier les retenant : purgées avec leurs preuves
      const retained = await tx.chat_report.findMany({
        where: { event_id: eventId, moderation_id: { not: null } },
        select: { moderation_id: true },
      });
      const keep = new Set(retained.map((r) => r.moderation_id!));
      const decisions = await tx.chat_moderation.findMany({
        where: {
          event_id: eventId,
          kind: { in: [...ROOM_DECISIONS] },
          report_id: null,
        },
        select: { id: true },
      });
      const drop = decisions.map((d) => d.id).filter((id) => !keep.has(id));
      if (drop.length) {
        await tx.chat_evidence.updateMany({
          where: { moderation_id: { in: drop }, report_id: null },
          data: { release_after: now },
        });
        await tx.notification.deleteMany({
          where: {
            resource_type: 'chat_moderation',
            resource_id: { in: drop },
          },
        });
        await tx.chat_moderation.deleteMany({ where: { id: { in: drop } } });
      }
      await tx.notification.deleteMany({
        where: {
          OR: [
            { event_id: eventId, kind: { in: ROOM_KINDS } },
            { resource_type: 'chat_room', resource_id: roomId },
          ],
        },
      });
      await tx.chat_room.update({
        where: { id: roomId },
        data: { purged_at: now, last_message_id: null, last_message_at: null },
      });
    }, RC);
    return true;
  }

  /** Dossiers résolus depuis plus de 3 mois : décision, preuves et notifications supprimées. */
  async purgeReports(now = new Date()) {
    const due = await this.prisma.chat_report.findMany({
      where: { status: { not: 'open' }, purge_after: { lte: now } },
      select: { id: true, moderation_id: true },
      take: 200,
    });
    for (const r of due) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.chat_evidence.updateMany({
            where: { report_id: r.id },
            data: { release_after: now },
          });
          // Décisions de salon rattachées à ce seul dossier (exclusions : fait métier conservé)
          const mods = await tx.chat_moderation.findMany({
            where: {
              OR: [
                { report_id: r.id },
                ...(r.moderation_id ? [{ id: r.moderation_id }] : []),
              ],
              kind: { in: [...ROOM_DECISIONS] },
            },
            select: { id: true, room_id: true },
          });
          const stillUsed = await tx.chat_report.findMany({
            where: {
              id: { not: r.id },
              moderation_id: { in: mods.map((m) => m.id) },
            },
            select: { moderation_id: true },
          });
          const used = new Set(stillUsed.map((x) => x.moderation_id));
          const roomAlive = new Set(
            (
              await tx.chat_message.findMany({
                where: {
                  room_id: {
                    in: mods.flatMap((m) => (m.room_id ? [m.room_id] : [])),
                  },
                },
                select: { room_id: true },
                distinct: ['room_id'],
              })
            ).map((m) => m.room_id),
          );
          const drop = mods
            .filter(
              (m) =>
                !used.has(m.id) && !(m.room_id && roomAlive.has(m.room_id)),
            )
            .map((m) => m.id);
          if (drop.length) {
            await tx.notification.deleteMany({
              where: {
                resource_type: 'chat_moderation',
                resource_id: { in: drop },
              },
            });
            await tx.chat_moderation.deleteMany({
              where: { id: { in: drop } },
            });
          }
          await tx.notification.deleteMany({
            where: { resource_type: 'chat_report', resource_id: r.id },
          });
          await tx.chat_report.delete({ where: { id: r.id } });
        }, RC);
      } catch {
        this.logger.warn(
          `Purge du dossier #${r.id} interrompue (nouvel essai)`,
        );
      }
    }
    return due.length;
  }

  /** Preuves échues : fichier isolé puis ligne (rejouable ; orphelins balayés). */
  async releaseEvidence(now = new Date()) {
    let released = 0;
    for (;;) {
      const rows = await this.prisma.chat_evidence.findMany({
        where: {
          release_after: { lte: now },
          // Jamais une preuve encore rattachée à un dossier ouvert
          OR: [
            { report_id: null },
            { report_id: { notIn: await this.openReportIds() } },
          ],
        },
        select: { id: true, storage_key: true },
        take: BATCH,
      });
      if (rows.length === 0) break;
      await this.prisma.chat_evidence.deleteMany({
        where: { id: { in: rows.map((r) => r.id) } },
      });
      for (const r of rows)
        if (r.storage_key)
          await this.storage
            .remove('evidence', r.storage_key)
            .catch(() => undefined);
      released += rows.length;
      if (rows.length < BATCH) break;
    }
    // Copies isolées sans ligne (transaction annulée après copie) : supprimées après 1 h
    const names = await this.storage
      .list('evidence', ORPHAN_GRACE_MS)
      .catch(() => [] as string[]);
    if (names.length) {
      const known = new Set(
        (
          await this.prisma.chat_evidence.findMany({
            where: { storage_key: { in: names } },
            select: { storage_key: true },
          })
        ).map((r) => r.storage_key),
      );
      for (const name of names)
        if (!known.has(name))
          await this.storage.remove('evidence', name).catch(() => undefined);
    }
    return released;
  }

  private async openReportIds() {
    const rows = await this.prisma.chat_report.findMany({
      where: { status: 'open' },
      select: { id: true },
    });
    return rows.length ? rows.map((r) => r.id) : [-1];
  }
}
