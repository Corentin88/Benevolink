import { asText } from './discovery-rules';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_media_status,
  event_status,
  organization_status,
} from 'prisma/generated/prisma/enums';
import {
  AntivirusService,
  nextScanDelay,
  SCAN_GIVE_UP_MS,
} from 'src/antivirus/antivirus.service';
import { AntivirusUnavailableError } from 'src/antivirus/clamd';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { FileRejectedError, inspectFile } from 'src/antivirus/file-inspection';
import {
  processVariants,
  VARIANT_WIDTHS,
  type ImageFormat,
  type VariantWidth,
} from 'src/antivirus/image-processing';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

/** Fichier reçu (multer, mémoire) */
export interface UploadedMedia {
  buffer: Buffer;
  size: number;
  originalname?: string;
}

export const MEDIA_MAX = 10;
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
const TICK_MS = 60_000;
const ORPHAN_GRACE_MS = 3_600_000;

const conflict = (message: string, code: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', message, code });
const badRequest = (message: string, code: string) =>
  new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code,
  });

const variantKey = (key: string, w: VariantWidth) => `${key}-w${w}`;
const widthsOf = (raw: unknown): VariantWidth[] =>
  Array.isArray(raw)
    ? raw.filter((w): w is VariantWidth =>
        (VARIANT_WIDTHS as readonly number[]).includes(w as number),
      )
    : [];

/**
 * Galerie des événements (6.7, 6.15) : couverture (position 0) + 9 photos, JPEG/PNG/WebP, 10 Mo
 * avant traitement. Contenu réel contrôlé (`inspectFile`), image réencodée par Sharp en variantes
 * WebP sans métadonnées, analysée par ClamAV en quarantaine (`media_quarantine`) puis déplacée en
 * zone `media` — distincte du chat, jamais soumise à sa purge J+7. Aucun fichier non validé n'est
 * servi ; lecture publique seulement si l'événement est visible (`canViewEvent`), avec cache privé
 * pour un brouillon. Antivirus indisponible : nouvel essai (1 → 30 min), abandon à 24 h.
 */
@Injectable()
export class EventMediaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventMediaService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorageService,
    private readonly antivirus: AntivirusService,
    private readonly access: ResourceAccessService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.rescan();
      await this.sweepOrphans();
    } catch {
      this.logger.warn('Traitement de la galerie interrompu');
    } finally {
      this.running = false;
    }
  }

  private view(
    m: {
      id: number;
      alt: string | null;
      width: number;
      height: number;
      variants: unknown;
      status?: event_media_status;
      position?: number;
    },
    team = false,
  ) {
    return {
      id: m.id,
      alt: m.alt,
      width: m.width,
      height: m.height,
      variants: widthsOf(m.variants),
      ...(team ? { status: m.status, position: m.position } : {}),
    };
  }

  /** Photos publiques d'un événement (fiche) : disponibles seulement, dans l'ordre. */
  async publicList(eventId: number) {
    const rows = await this.prisma.event_media.findMany({
      where: { event_id: eventId, status: event_media_status.available },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => this.view(r));
  }

  async teamList(eventId: number, user: AuthUser) {
    await this.access.assertCanManageEvent(eventId, user, 'edit');
    const rows = await this.prisma.event_media.findMany({
      where: {
        event_id: eventId,
        status: {
          in: [event_media_status.quarantined, event_media_status.available],
        },
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => this.view(r, true));
  }

  async upload(
    eventId: number,
    user: AuthUser,
    file: UploadedMedia | undefined,
  ) {
    await this.access.assertCanManageEvent(eventId, user, 'edit');
    if (!file?.buffer?.length)
      throw badRequest('Fichier manquant.', 'FILE_EMPTY');
    if (file.size > MEDIA_MAX_BYTES)
      throw badRequest('Image de 10 Mo au plus.', 'FILE_TOO_LARGE');
    let format: ImageFormat;
    let variants: Awaited<ReturnType<typeof processVariants>>;
    try {
      const inspected = inspectFile(file.buffer, file.originalname ?? '', [
        'jpeg',
        'png',
        'webp',
      ]);
      format = inspected.format as ImageFormat;
      variants = await processVariants(inspected.buffer, format);
    } catch (error) {
      if (error instanceof FileRejectedError)
        throw badRequest(error.message, error.code);
      throw error;
    }
    const key = this.storage.newKey();
    const widths = [...variants.files.keys()];
    const total = [...variants.files.values()].reduce(
      (s, b) => s + b.length,
      0,
    );
    const sha = createHash('sha256')
      .update(variants.files.get(widths[widths.length - 1])!)
      .digest('hex');

    // Réservation sous verrou de l'événement : 10 photos au plus, même en concurrence
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
      const used = await tx.event_media.count({
        where: {
          event_id: eventId,
          status: {
            in: [event_media_status.quarantined, event_media_status.available],
          },
        },
      });
      if (used >= MEDIA_MAX)
        throw conflict(`${MEDIA_MAX} photos au maximum.`, 'MEDIA_LIMIT');
      const last = await tx.event_media.aggregate({
        where: {
          event_id: eventId,
          status: {
            in: [event_media_status.quarantined, event_media_status.available],
          },
        },
        _max: { position: true },
      });
      return tx.event_media.create({
        data: {
          event_id: eventId,
          uploader_id: user.userId,
          storage_key: key,
          position: (last._max.position ?? -1) + 1,
          width: variants.width,
          height: variants.height,
          variants: widths,
          size_bytes: total,
          sha256: sha,
        },
      });
    });
    try {
      for (const [w, data] of variants.files)
        await this.storage.write('media_quarantine', variantKey(key, w), data);
    } catch (error) {
      await this.prisma.event_media.update({
        where: { id: row.id },
        data: {
          status: event_media_status.rejected,
          rejected_reason: 'STORAGE',
        },
      });
      await this.removeFiles(key, widths);
      throw error;
    }
    await this.scan(row.id, key, widths, [...variants.files.values()]);
    const fresh = await this.prisma.event_media.findUniqueOrThrow({
      where: { id: row.id },
    });
    return this.view(fresh, true);
  }

  /** Analyse : sain → zone publique ; infecté → supprimé ; indisponible → nouvel essai. */
  private async scan(
    id: number,
    key: string,
    widths: VariantWidth[],
    buffers?: Buffer[],
  ) {
    const now = new Date();
    try {
      const contents =
        buffers ??
        (await Promise.all(
          widths.map((w) =>
            this.storage.read('media_quarantine', variantKey(key, w)),
          ),
        ));
      for (const content of contents) {
        const verdict = await this.antivirus.scan(content);
        if (verdict.status !== 'clean') {
          await this.prisma.event_media.update({
            where: { id },
            data: {
              status: event_media_status.infected,
              rejected_reason: 'INFECTED',
              next_scan_at: null,
            },
          });
          await this.removeFiles(key, widths);
          return;
        }
      }
      for (const w of widths)
        await this.storage.move(
          'media_quarantine',
          'media',
          variantKey(key, w),
        );
      await this.prisma.event_media.update({
        where: { id },
        data: {
          status: event_media_status.available,
          next_scan_at: null,
          scan_claim: null,
        },
      });
    } catch (error) {
      if (!(error instanceof AntivirusUnavailableError)) throw error;
      const row = await this.prisma.event_media.findUnique({
        where: { id },
        select: { scan_attempts: true, created_at: true },
      });
      if (!row) return;
      if (now.getTime() - row.created_at.getTime() >= SCAN_GIVE_UP_MS) {
        await this.prisma.event_media.update({
          where: { id },
          data: {
            status: event_media_status.rejected,
            rejected_reason: 'SCAN_UNAVAILABLE',
            next_scan_at: null,
          },
        });
        await this.removeFiles(key, widths);
        return;
      }
      await this.prisma.event_media.update({
        where: { id },
        data: {
          scan_attempts: { increment: 1 },
          next_scan_at: new Date(
            now.getTime() + nextScanDelay(row.scan_attempts),
          ),
          scan_claim: null,
        },
      });
    }
  }

  /** Reprise des analyses en attente (réservation par jeton : un seul traitement par photo). */
  async rescan(now = new Date()) {
    const due = await this.prisma.event_media.findMany({
      where: {
        status: event_media_status.quarantined,
        next_scan_at: { lte: now },
      },
      select: { id: true, storage_key: true, variants: true },
      take: 20,
    });
    let done = 0;
    for (const m of due) {
      const claim = randomUUID();
      const { count } = await this.prisma.event_media.updateMany({
        where: {
          id: m.id,
          status: event_media_status.quarantined,
          scan_claim: null,
        },
        data: { scan_claim: claim },
      });
      if (!count) continue;
      await this.scan(m.id, m.storage_key, widthsOf(m.variants));
      done++;
    }
    return done;
  }

  private async removeFiles(key: string, widths: VariantWidth[]) {
    for (const w of widths) {
      await this.storage.remove('media_quarantine', variantKey(key, w));
      await this.storage.remove('media', variantKey(key, w));
    }
  }

  private async owned(mediaId: number, user: AuthUser) {
    const m = await this.prisma.event_media.findFirst({
      where: {
        id: mediaId,
        status: {
          in: [event_media_status.quarantined, event_media_status.available],
        },
      },
    });
    if (!m) throw new NotFoundException('Photo introuvable');
    await this.access.assertCanManageEvent(m.event_id, user, 'edit');
    return m;
  }

  /** Nouvel ordre complet (la première photo devient la couverture). */
  async reorder(eventId: number, user: AuthUser, ids: unknown) {
    await this.access.assertCanManageEvent(eventId, user, 'edit');
    if (!Array.isArray(ids) || ids.some((i) => !Number.isInteger(i)))
      throw new BadRequestException('Ordre invalide');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
      const current = await tx.event_media.findMany({
        where: {
          event_id: eventId,
          status: {
            in: [event_media_status.quarantined, event_media_status.available],
          },
        },
        select: { id: true },
      });
      const set = new Set(current.map((c) => c.id));
      if (
        ids.length !== set.size ||
        !ids.every((i) => set.has(i as number)) ||
        new Set(ids).size !== ids.length
      )
        throw new BadRequestException(
          'L’ordre doit contenir chaque photo une fois.',
        );
      for (const [position, id] of (ids as number[]).entries())
        await tx.event_media.update({ where: { id }, data: { position } });
    });
    return this.teamList(eventId, user);
  }

  async update(mediaId: number, user: AuthUser, alt: unknown) {
    const m = await this.owned(mediaId, user);
    const text =
      alt === null || alt === undefined
        ? null
        : asText(alt).trim().slice(0, 150) || null;
    const updated = await this.prisma.event_media.update({
      where: { id: m.id },
      data: { alt: text },
    });
    return this.view(updated, true);
  }

  /** Suppression : base puis disque. */
  async remove(mediaId: number, user: AuthUser) {
    const m = await this.owned(mediaId, user);
    await this.prisma.event_media.update({
      where: { id: m.id },
      data: { status: event_media_status.deleted, next_scan_at: null },
    });
    await this.removeFiles(m.storage_key, widthsOf(m.variants));
    return { deleted: true };
  }

  /**
   * Contenu d'une variante : photo disponible ET événement visible du lecteur (droits revérifiés à
   * chaque accès). Variante servie = la plus petite au moins aussi large que demandé, sinon la
   * plus grande.
   */
  async content(mediaId: number, rawWidth: number, user: AuthUser | undefined) {
    const m = await this.prisma.event_media.findFirst({
      where: { id: mediaId, status: event_media_status.available },
      select: {
        storage_key: true,
        variants: true,
        event: {
          select: {
            id: true,
            status: true,
            organization: {
              select: {
                user_id: true,
                status: true,
                organization_manager: {
                  where: { user_id: user?.userId ?? -1 },
                  select: { user_id: true },
                },
              },
            },
          },
        },
      },
    });
    if (!m || !this.access.canViewEvent(m.event, user)) {
      // Brouillon : l'équipe déléguée garde l'accès
      if (
        !m ||
        !user ||
        !(await this.access.eventCapabilitiesFor(m.event.id, user)).includes(
          'edit',
        )
      )
        throw new NotFoundException('Photo introuvable');
    }
    const widths = widthsOf(m.variants).sort((a, b) => a - b);
    const width =
      widths.find((w) => w >= rawWidth) ?? widths[widths.length - 1];
    if (!width) throw new NotFoundException('Photo introuvable');
    const isPublic =
      m.event.status !== event_status.draft &&
      (!m.event.organization ||
        m.event.organization.status === organization_status.active);
    return {
      stream: this.storage.stream('media', variantKey(m.storage_key, width)),
      cacheControl: isPublic ? 'public, max-age=3600' : 'private, no-store',
    };
  }

  /** Fichiers de la zone `media` sans photo disponible correspondante (abandon, crash). */
  async sweepOrphans() {
    let removed = 0;
    for (const area of ['media', 'media_quarantine'] as const) {
      const names = await this.storage.list(area, ORPHAN_GRACE_MS);
      const keys = [
        ...new Set(
          names
            .map((n) => n.slice(0, 32))
            .filter((k) => /^[a-f0-9]{32}$/.test(k)),
        ),
      ];
      for (let i = 0; i < keys.length; i += 200) {
        const chunk = keys.slice(i, i + 200);
        const live = new Set(
          (
            await this.prisma.event_media.findMany({
              where: {
                storage_key: { in: chunk },
                status:
                  area === 'media'
                    ? event_media_status.available
                    : event_media_status.quarantined,
              },
              select: { storage_key: true },
            })
          ).map((r) => r.storage_key),
        );
        for (const name of names)
          if (
            chunk.includes(name.slice(0, 32)) &&
            !live.has(name.slice(0, 32))
          ) {
            await this.storage.remove(area, name);
            removed++;
          }
      }
    }
    return removed;
  }
}
