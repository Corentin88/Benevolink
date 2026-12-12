import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import type { chat_attachment_kind } from 'prisma/generated/prisma/enums';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { AntivirusUnavailableError } from 'src/antivirus/clamd';
import {
  AntivirusService,
  SCAN_GIVE_UP_MS,
  nextScanDelay,
} from 'src/antivirus/antivirus.service';
import {
  FileRejectedError,
  inspectFile,
  safeDisplayName,
} from 'src/antivirus/file-inspection';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { ChatService } from './chat.service';
import { verifyPreviewToken } from './chat-preview';
import { outranks } from './chat-moderation-rules';
import { processImage } from 'src/antivirus/image-processing';
import { notify } from 'src/notification/notify';
import { ChatAccessService, ChatRoomContext } from './chat-access.service';
import {
  ABANDON_AFTER_MS,
  DAY_EXCLUDED,
  OCCUPYING,
  QUOTA_MESSAGES,
  RESERVATION_TIMEOUT_MS,
  TEAM_FORMATS,
  VOLUNTEER_FORMATS,
  chatQuotas,
  quotaRefusal,
} from './chat-attachment-rules';
import { ChatMessageService } from './chat-message.service';
import { ChatRealtimeService } from './chat-realtime.service';
import {
  ATTACHMENT_SELECT,
  attachmentView,
  publicStatus,
} from './chat-attachment-view';

const RC = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 20_000,
};
const SCAN_TICK_MS = 5_000;
const SWEEP_EVERY_TICKS = 120; // ~10 min
const SCAN_BATCH = 4;
const SCAN_LOCK_MS = 2 * 60_000;
const ORPHAN_GRACE_MS = 60 * 60_000;

export interface UploadedChatFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

const notFound = () =>
  new NotFoundException({
    statusCode: 404,
    message: 'Fichier introuvable',
    code: 'CHAT_ATTACHMENT_NOT_FOUND',
  });

const isTeam = (c: ChatRoomContext) =>
  !!c.access.role && c.access.role !== 'volunteer';

/**
 * Pièces jointes du chat (lot 7g). Téléversement HTTP → contrôle du contenu réel → réservation
 * du quota sous verrous (salon puis compte) → écriture en quarantaine → analyse ClamAV → mise à
 * disposition. Toute lecture revérifie les droits du salon (`ChatAccessService`) : une perte de
 * droits bloque aussi les fichiers. Aucune URL publique : octets servis par l'API uniquement.
 */
@Injectable()
export class ChatAttachmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatAttachmentService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticks = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly storage: FileStorageService,
    private readonly antivirus: AntivirusService,
    private readonly realtime: ChatRealtimeService,
    private readonly messages: ChatMessageService,
    private readonly chat: ChatService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.tick(), SCAN_TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.processScans();
      if (this.ticks++ % SWEEP_EVERY_TICKS === 0) await this.sweep();
    } catch {
      this.logger.warn('Traitement des pièces jointes interrompu');
    } finally {
      this.running = false;
    }
  }

  // ── Quotas et formats ──

  async quota(roomId: number, user: AuthUser) {
    const c = await this.readable(roomId, user);
    const team = isTeam(c);
    const q = chatQuotas();
    const usage = await this.usage(this.prisma, roomId, user.userId);
    const role = team ? q.team : q.volunteer;
    return {
      role: team ? 'team' : 'volunteer',
      canUpload: c.access.permissions.write,
      fileMax: role.fileMax,
      filesPerMessage: role.filesPerMessage,
      perDay: role.perDay,
      perEvent: role.perEvent,
      usedDay: usage.userDay,
      usedEvent: usage.userEvent,
      eventTotal: q.eventTotal,
      eventUsed: usage.eventTotal,
      formats: team ? TEAM_FORMATS : VOLUNTEER_FORMATS,
    };
  }

  private async usage(
    db: PrismaService | Prisma.TransactionClient,
    roomId: number,
    userId: number,
  ) {
    const since = new Date(Date.now() - 24 * 3_600_000);
    const occupying = { status: { in: [...OCCUPYING] } };
    const [day, userEvent, total, volunteers] = await Promise.all([
      db.chat_attachment.aggregate({
        where: {
          uploader_id: userId,
          created_at: { gt: since },
          status: { notIn: [...DAY_EXCLUDED] },
        },
        _sum: { size_bytes: true },
      }),
      db.chat_attachment.aggregate({
        where: { room_id: roomId, uploader_id: userId, ...occupying },
        _sum: { size_bytes: true },
      }),
      db.chat_attachment.aggregate({
        where: { room_id: roomId, ...occupying },
        _sum: { size_bytes: true },
      }),
      db.chat_attachment.aggregate({
        where: { room_id: roomId, uploader_team: false, ...occupying },
        _sum: { size_bytes: true },
      }),
    ]);
    return {
      userDay: day._sum.size_bytes ?? 0,
      userEvent: userEvent._sum.size_bytes ?? 0,
      eventTotal: total._sum.size_bytes ?? 0,
      eventVolunteers: volunteers._sum.size_bytes ?? 0,
    };
  }

  // ── Téléversement ──

  async upload(
    roomId: number,
    user: AuthUser,
    file: UploadedChatFile | undefined,
  ) {
    if (!file?.buffer?.length)
      throw new BadRequestException({
        statusCode: 400,
        message: 'Fichier manquant.',
        code: 'FILE_EMPTY',
      });
    const c = await this.readable(roomId, user);
    if (!c.access.permissions.write)
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Cette conversation est en lecture seule.',
        code: 'CHAT_READ_ONLY',
      });
    const team = isTeam(c);
    const q = chatQuotas();
    const role = team ? q.team : q.volunteer;
    if (file.buffer.length > role.fileMax)
      throw this.quotaError('FILE_TOO_LARGE');
    let inspected: ReturnType<typeof inspectFile>;
    try {
      inspected = inspectFile(
        file.buffer,
        file.originalname ?? '',
        team ? TEAM_FORMATS : VOLUNTEER_FORMATS,
      );
      // Images : réencodage serveur (≤ 2560 px, aucune métadonnée) AVANT tout stockage ; seul le
      // fichier réencodé est mis en quarantaine, analysé, puis rendu accessible.
      if (
        inspected.format === 'jpeg' ||
        inspected.format === 'png' ||
        inspected.format === 'webp'
      ) {
        const image = await processImage(inspected.buffer, inspected.format);
        inspected = {
          ...inspected,
          buffer: image.buffer,
          width: image.width,
          height: image.height,
        };
      }
    } catch (e) {
      if (e instanceof FileRejectedError)
        throw new BadRequestException({
          statusCode: 400,
          message: e.message,
          code: e.code,
        });
      throw e;
    }
    const content = inspected.buffer;
    const key = this.storage.newKey();
    // Réservation : quota contrôlé sous verrous (salon, puis compte) — téléversements concurrents
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat_room WHERE id = ${roomId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM user WHERE id = ${user.userId} FOR UPDATE`;
      const fresh = await this.access.forEvent(c.eventId, user.userId, tx);
      if (!fresh.access.permissions.write)
        throw new ForbiddenException({
          statusCode: 403,
          message: 'Cette conversation est en lecture seule.',
          code: 'CHAT_READ_ONLY',
        });
      const freshTeam = isTeam(fresh);
      const refusal = quotaRefusal(
        q,
        freshTeam,
        content.length,
        await this.usage(tx, roomId, user.userId),
      );
      if (refusal) throw this.quotaError(refusal);
      return tx.chat_attachment.create({
        data: {
          room_id: roomId,
          uploader_id: user.userId,
          uploader_team: freshTeam,
          storage_key: key,
          original_name: safeDisplayName(
            file.originalname ?? '',
            inspected.extension,
          ),
          extension: inspected.extension,
          mime: inspected.mime,
          kind: inspected.kind,
          size_bytes: content.length,
          sha256: createHash('sha256').update(content).digest('hex'),
          width: inspected.width,
          height: inspected.height,
          status: 'reserved',
        },
        select: { id: true },
      });
    }, RC);
    try {
      await this.storage.write('quarantine', key, content);
    } catch {
      await this.prisma.chat_attachment.update({
        where: { id: row.id },
        data: { status: 'rejected', reject_reason: 'STORAGE_ERROR' },
      });
      throw new HttpException(
        {
          statusCode: 503,
          message: 'Enregistrement du fichier impossible, réessayez.',
          code: 'STORAGE_ERROR',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const updated = await this.prisma.chat_attachment.update({
      where: { id: row.id },
      data: { status: 'quarantined', next_scan_at: new Date() },
      select: ATTACHMENT_SELECT,
    });
    // Analyse au plus tôt (le passage périodique reste la garantie)
    if (process.env.JEST_WORKER_ID === undefined) void this.tick();
    return attachmentView(updated);
  }

  private quotaError(code: keyof typeof QUOTA_MESSAGES) {
    return new HttpException(
      { statusCode: 413, message: QUOTA_MESSAGES[code], code },
      HttpStatus.PAYLOAD_TOO_LARGE,
    );
  }

  // ── Lecture ──

  /** Fichiers partagés d'un salon : disponibles, dans un message présent ; recherche et filtres. */
  async list(
    roomId: number,
    user: AuthUser,
    query: {
      q?: string;
      kind?: chat_attachment_kind;
      mine?: boolean;
      cursor?: number;
      limit?: number;
    },
  ) {
    const c = await this.readable(roomId, user);
    const limit = Math.min(Math.max(query.limit ?? 24, 1), 60);
    const rows = await this.prisma.chat_attachment.findMany({
      where: {
        room_id: roomId,
        status: 'available',
        message: { deleted_at: null, removed_at: null },
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.mine ? { uploader_id: user.userId } : {}),
        ...(query.q
          ? { original_name: { contains: query.q.slice(0, 100) } }
          : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: ATTACHMENT_SELECT,
    });
    const page = rows.slice(0, limit);
    // Lot 7j : auteur (identité minimale du salon, « compte supprimé » = null) ; 7h : retrait
    const uploaderIds = [
      ...new Set(page.flatMap((r) => (r.uploader_id ? [r.uploader_id] : []))),
    ];
    const [identities, authors, members] = await Promise.all([
      this.chat.identities(uploaderIds),
      this.prisma.chat_message.findMany({
        where: {
          id: { in: page.flatMap((r) => (r.message_id ? [r.message_id] : [])) },
        },
        select: { id: true, author_role: true },
      }),
      c.access.permissions.moderate
        ? this.access.roomMembers(c.eventId)
        : Promise.resolve(null),
    ]);
    const who = new Map(identities.map((i) => [i.userId, i]));
    const frozen = new Map(authors.map((m) => [m.id, m.author_role]));
    return {
      items: page.map((r) => ({
        ...attachmentView(r),
        uploader: r.uploader_id ? (who.get(r.uploader_id) ?? null) : null,
        moderatable:
          !!members &&
          outranks(
            c.access.role,
            user.userId,
            r.uploader_id,
            r.uploader_id ? members.roles.get(r.uploader_id) : null,
            r.message_id ? frozen.get(r.message_id) : null,
          ),
      })),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }

  async get(id: number, user: AuthUser) {
    const { row } = await this.visible(id, user);
    return attachmentView(row);
  }

  /** Octets d'un fichier disponible : droits du salon revérifiés à chaque téléchargement. */
  /**
   * Lot 7j : lecture par jeton d'aperçu (60 s). À CHAQUE requête : signature et échéance, compte
   * actif (ni supprimé ni suspendu), droits du salon recalculés (exclusion, perte d'affectation,
   * salon expiré, contenu retiré ou supprimé) — un jeton valide ne survit à aucune révocation.
   */
  async openPreview(id: number, token: string) {
    const expired = () =>
      new NotFoundException({
        statusCode: 404,
        message: 'Aperçu expiré.',
        code: 'PREVIEW_EXPIRED',
      });
    const userId = verifyPreviewToken(token, id);
    if (!userId) throw expired();
    const account = await this.chat.previewAccount(userId);
    if (!account) throw expired();
    let file: Awaited<ReturnType<ChatAttachmentService['open']>>;
    try {
      file = await this.open(id, account);
    } catch {
      throw expired();
    }
    if (!file.inlineAllowed) {
      file.stream.destroy();
      throw new NotFoundException({
        statusCode: 404,
        message: 'Aperçu indisponible.',
        code: 'PREVIEW_UNAVAILABLE',
      });
    }
    return file;
  }

  async open(id: number, user: AuthUser) {
    const { row, key } = await this.visible(id, user);
    if (row.status !== 'available')
      throw new HttpException(
        {
          statusCode: 409,
          message:
            publicStatus(row.status) === 'scanning'
              ? 'Analyse antivirus en cours.'
              : 'Fichier indisponible.',
          code:
            publicStatus(row.status) === 'scanning'
              ? 'ATTACHMENT_SCANNING'
              : 'ATTACHMENT_UNAVAILABLE',
        },
        HttpStatus.CONFLICT,
      );
    if (!(await this.storage.exists('files', key))) {
      await this.prisma.chat_attachment.updateMany({
        where: { id, status: 'available' },
        data: { status: 'rejected', reject_reason: 'FILE_MISSING' },
      });
      throw new GoneException({
        statusCode: 410,
        message: 'Fichier indisponible.',
        code: 'ATTACHMENT_UNAVAILABLE',
      });
    }
    return {
      stream: this.storage.stream('files', key),
      name: row.original_name,
      mime: row.mime,
      size: row.size_bytes,
      inlineAllowed: row.kind === 'image' || row.kind === 'pdf',
    };
  }

  /**
   * Visibilité : participant autorisé du salon ; fichier non joint = déposant seul ; message
   * supprimé ou retiré, fichier supprimé ou expiré = introuvable (aucun ancien lien ne fonctionne).
   */
  private async visible(id: number, user: AuthUser) {
    const row = await this.prisma.chat_attachment.findUnique({
      where: { id },
      select: {
        ...ATTACHMENT_SELECT,
        storage_key: true,
        room: { select: { event_id: true } },
        message: { select: { deleted_at: true, removed_at: true } },
      },
    });
    if (!row || row.status === 'deleted' || row.status === 'expired')
      throw notFound();
    let c: ChatRoomContext;
    try {
      c = await this.access.forEvent(row.room.event_id, user.userId);
    } catch {
      throw notFound();
    }
    if (!c.access.permissions.read) throw notFound();
    if (row.message_id === null && row.uploader_id !== user.userId)
      throw notFound();
    if (row.message && (row.message.deleted_at || row.message.removed_at))
      throw notFound();
    return { row, key: row.storage_key, context: c };
  }

  // ── Suppression ──

  /** Suppression de son propre fichier tant que le salon est ouvert. */
  async remove(id: number, user: AuthUser) {
    const { row, key, context } = await this.visible(id, user);
    if (row.uploader_id !== user.userId)
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Seul le déposant peut supprimer ce fichier.',
        code: 'CHAT_ATTACHMENT_FORBIDDEN',
      });
    if (!context.access.permissions.write)
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Cette conversation est en lecture seule.',
        code: 'CHAT_READ_ONLY',
      });
    await this.prisma.$transaction(async (tx) => {
      await tx.chat_attachment.update({
        where: { id },
        data: { status: 'deleted', deleted_at: new Date() },
      });
      if (row.message_id !== null)
        await tx.chat_message.update({
          where: { id: row.message_id },
          data: {
            attachment_count: { decrement: 1 },
            version: { increment: 1 },
          },
        });
    }, RC);
    // Base d'abord, disque ensuite : un arrêt entre les deux laisse un orphelin balayé plus tard
    await this.storage.removeEverywhere(key);
    await this.announce(
      row.room_id,
      row.message_id,
      row.uploader_id,
      id,
      'deleted',
    );
    return { id, status: 'deleted' as const };
  }

  /** Fichiers d'un message supprimé (appelé après validation de la suppression). */
  async removeForMessage(messageId: number) {
    const rows = await this.prisma.chat_attachment.findMany({
      where: { message_id: messageId, status: { in: [...OCCUPYING] } },
      select: { id: true, storage_key: true },
    });
    if (rows.length === 0) return;
    await this.prisma.chat_attachment.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { status: 'deleted', deleted_at: new Date() },
    });
    for (const r of rows) await this.storage.removeEverywhere(r.storage_key);
  }

  // ── Analyse antivirus ──

  /** Un passage : réservation atomique d'un lot, analyse, verdict. Jamais « sain » sans certitude. */
  async processScans(now = new Date()) {
    const token = randomUUID();
    await this.prisma.$executeRaw`
      UPDATE chat_attachment
      SET scan_claim = ${token}, scan_locked_until = ${new Date(now.getTime() + SCAN_LOCK_MS)}
      WHERE status = 'quarantined'
        AND (next_scan_at IS NULL OR next_scan_at <= ${now})
        AND (scan_locked_until IS NULL OR scan_locked_until < ${now})
      ORDER BY id
      LIMIT ${SCAN_BATCH}`;
    const rows = await this.prisma.chat_attachment.findMany({
      where: { scan_claim: token, status: 'quarantined' },
      select: {
        id: true,
        room_id: true,
        message_id: true,
        uploader_id: true,
        storage_key: true,
        scan_attempts: true,
        created_at: true,
        room: { select: { event_id: true } },
      },
    });
    const result = { clean: 0, infected: 0, retried: 0, rejected: 0 };
    await Promise.all(
      rows.map(async (row) => {
        const guard = {
          id: row.id,
          scan_claim: token,
          status: 'quarantined' as const,
        };
        const area = (await this.storage.exists('quarantine', row.storage_key))
          ? ('quarantine' as const)
          : (await this.storage.exists('files', row.storage_key))
            ? ('files' as const)
            : null;
        if (!area) {
          await this.reject(guard, row, 'FILE_MISSING', 'rejected');
          result.rejected++;
          return;
        }
        try {
          const verdict = await this.antivirus.scan(
            await this.storage.read(area, row.storage_key),
          );
          if (verdict.status === 'clean') {
            if (area === 'quarantine')
              await this.storage.move('quarantine', 'files', row.storage_key);
            const { count } = await this.prisma.chat_attachment.updateMany({
              where: guard,
              data: {
                status: 'available',
                available_at: new Date(),
                scanned_at: new Date(),
                scan_attempts: { increment: 1 },
                scan_claim: null,
                scan_locked_until: null,
              },
            });
            if (count) {
              result.clean++;
              await this.announce(
                row.room_id,
                row.message_id,
                row.uploader_id,
                row.id,
                'available',
              );
            }
          } else {
            await this.reject(guard, row, 'INFECTED', 'infected');
            result.infected++;
          }
        } catch (e) {
          if (!(e instanceof AntivirusUnavailableError)) {
            this.logger.warn(`Analyse interrompue (fichier #${row.id})`);
          }
          const attempts = row.scan_attempts + 1;
          if (now.getTime() - row.created_at.getTime() >= SCAN_GIVE_UP_MS) {
            await this.reject(guard, row, 'SCAN_UNAVAILABLE', 'rejected');
            result.rejected++;
          } else {
            await this.prisma.chat_attachment.updateMany({
              where: guard,
              data: {
                scan_attempts: attempts,
                next_scan_at: new Date(now.getTime() + nextScanDelay(attempts)),
                scan_claim: null,
                scan_locked_until: null,
              },
            });
            result.retried++;
          }
        }
      }),
    );
    return result;
  }

  /** Refus : base puis disque, déposant informé (notification interne), aucune sanction. */
  private async reject(
    guard: { id: number; scan_claim: string; status: 'quarantined' },
    row: {
      id: number;
      room_id: number;
      message_id: number | null;
      uploader_id: number | null;
      storage_key: string;
      room: { event_id: number };
    },
    reason: string,
    status: 'rejected' | 'infected',
  ) {
    const changed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.chat_attachment.updateMany({
        where: guard,
        data: {
          status,
          reject_reason: reason,
          scanned_at: new Date(),
          scan_claim: null,
          scan_locked_until: null,
        },
      });
      if (count && row.uploader_id !== null)
        await notify(tx, [
          {
            userId: row.uploader_id,
            kind: 'attachment_rejected',
            title: 'Fichier refusé',
            body:
              reason === 'INFECTED'
                ? 'Un fichier que vous avez déposé a été refusé par l’analyse antivirus et supprimé.'
                : 'Un fichier que vous avez déposé n’a pas pu être analysé et a été supprimé.',
            link: `/mes-conversations/${row.room_id}`,
            resourceType: 'chat_attachment',
            resourceId: row.id,
            eventId: row.room.event_id,
            dedupeKey: `attachment-rejected:chat:${row.id}`,
            email: false,
          },
        ]);
      return count > 0;
    }, RC);
    if (!changed) return;
    await this.storage.removeEverywhere(row.storage_key);
    await this.announce(
      row.room_id,
      row.message_id,
      row.uploader_id,
      row.id,
      'rejected',
    );
  }

  /** Diffusion : message porteur au salon (droits revérifiés), état au déposant. */
  private async announce(
    roomId: number,
    messageId: number | null,
    uploaderId: number | null,
    attachmentId: number,
    status: string,
  ) {
    if (uploaderId !== null)
      this.realtime.toUser(uploaderId, 'attachment:updated', {
        roomId,
        attachmentId,
        messageId,
        status,
      });
    if (messageId !== null) await this.messages.broadcastMessage(messageId);
  }

  // ── Conservation ──

  /**
   * Balayage : réservations interrompues (1 h), téléversements abandonnés (24 h sans message),
   * fichiers temporaires et orphelins sur disque (sans ligne, ou ligne finale).
   */
  async sweep(now = new Date()) {
    const result = { reservations: 0, abandoned: 0, orphans: 0, temp: 0 };
    const stale = await this.prisma.chat_attachment.findMany({
      where: {
        OR: [
          {
            status: 'reserved',
            created_at: {
              lt: new Date(now.getTime() - RESERVATION_TIMEOUT_MS),
            },
          },
          {
            message_id: null,
            status: { in: ['quarantined', 'available'] },
            created_at: { lt: new Date(now.getTime() - ABANDON_AFTER_MS) },
          },
        ],
      },
      select: { id: true, status: true, storage_key: true },
      take: 500,
    });
    for (const r of stale) {
      const { count } = await this.prisma.chat_attachment.updateMany({
        where: { id: r.id, status: r.status },
        data: { status: 'expired', deleted_at: now },
      });
      if (!count) continue;
      await this.storage.removeEverywhere(r.storage_key);
      if (r.status === 'reserved') result.reservations++;
      else result.abandoned++;
    }
    for (const area of ['quarantine', 'files'] as const) {
      const names = (await this.storage.list(area, ORPHAN_GRACE_MS)).filter(
        (n) => /^[a-f0-9]{32}$/.test(n),
      );
      for (let i = 0; i < names.length; i += 200) {
        const chunk = names.slice(i, i + 200);
        const live = new Set(
          (
            await this.prisma.chat_attachment.findMany({
              where: {
                storage_key: { in: chunk },
                status: { in: [...OCCUPYING] },
              },
              select: { storage_key: true },
            })
          ).map((r) => r.storage_key),
        );
        for (const name of chunk)
          if (!live.has(name)) {
            await this.storage.remove(area, name);
            result.orphans++;
          }
      }
    }
    for (const name of await this.storage.list('tmp', ORPHAN_GRACE_MS)) {
      await this.storage.removeTmp(name);
      result.temp++;
    }
    return result;
  }

  /**
   * Préparation 7i : fichiers d'un salon purgés (base puis disque), preuves conservées exclues.
   * Non planifié avant le lot 7i.
   */
  async purgeRoomFiles(roomId: number) {
    const rows = await this.prisma.chat_attachment.findMany({
      where: {
        room_id: roomId,
        evidence_hold: false,
        status: { in: [...OCCUPYING] },
      },
      select: { id: true, storage_key: true },
    });
    if (rows.length)
      await this.prisma.chat_attachment.updateMany({
        where: { id: { in: rows.map((r) => r.id) } },
        data: { status: 'deleted', deleted_at: new Date() },
      });
    for (const r of rows) await this.storage.removeEverywhere(r.storage_key);
    return rows.length;
  }

  /**
   * Préparation 7h : copie isolée d'un fichier comme preuve d'un signalement (zone `evidence`,
   * hors purge du salon). Non exposé avant le lot 7h.
   */
  async preserveEvidence(
    id: number,
    reason: string,
    releaseAfter: Date | null,
  ) {
    const row = await this.prisma.chat_attachment.findUniqueOrThrow({
      where: { id },
      select: {
        storage_key: true,
        status: true,
        sha256: true,
        mime: true,
        size_bytes: true,
        message_id: true,
        room: { select: { event_id: true } },
      },
    });
    if (row.status !== 'available') return null;
    const key = this.storage.newKey();
    await this.storage.copy('files', 'evidence', row.storage_key, key);
    return this.prisma.$transaction(async (tx) => {
      await tx.chat_attachment.update({
        where: { id },
        data: { evidence_hold: true },
      });
      return tx.chat_evidence.create({
        data: {
          event_id: row.room.event_id,
          message_id: row.message_id,
          attachment_id: id,
          storage_key: key,
          sha256: row.sha256,
          mime: row.mime,
          size_bytes: row.size_bytes,
          reason: reason.slice(0, 60),
          release_after: releaseAfter,
        },
      });
    }, RC);
  }

  private async readable(roomId: number, user: AuthUser) {
    const c = await this.access.forRoom(roomId, user.userId);
    if (!c.access.permissions.read)
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Cette conversation a expiré.',
        code: 'CHAT_EXPIRED',
      });
    return c;
  }
}
