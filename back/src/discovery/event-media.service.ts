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
import { randomUUID } from 'node:crypto';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_media_status,
  event_status,
  organization_status,
} from 'prisma/generated/prisma/enums';
import {
  ImagePipelineService,
  pickWidth,
  widthsOf,
  type ScanUpdate,
  type UploadedImage,
} from 'src/antivirus/image-pipeline.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

/** Fichier reçu (multer, mémoire) */
export type UploadedMedia = UploadedImage;

export const MEDIA_MAX = 10;
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
const TICK_MS = 60_000;

const conflict = (message: string, code: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', message, code });

/**
 * Galerie des événements (6.7, 6.15) : couverture (position 0) + 9 photos, JPEG/PNG/WebP, 10 Mo
 * avant traitement. Contenu réel contrôlé (`inspectFile`), image réencodée par Sharp en variantes
 * WebP sans métadonnées, analysée par ClamAV en quarantaine (`media_quarantine`) puis déplacée en
 * zone `media` — distincte du chat, jamais soumise à sa purge J+7. Aucun fichier non validé n'est
 * servi ; lecture publique seulement si l'événement est visible (`canViewEvent`), avec cache privé
 * pour un brouillon. Antivirus indisponible : nouvel essai (1 → 30 min), abandon à 24 h.
 */
/** Report d'une analyse en échec inattendu (fichier absent, erreur disque) */
const RESCAN_FAILURE_DELAY_MS = 10 * 60_000;

@Injectable()
export class EventMediaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventMediaService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ImagePipelineService,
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
      // Balayage commun aux zones `media` (galerie, logos, couvertures, avatars)
      await this.images.sweepOrphans();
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
    const image = await this.images.prepare(file, {
      maxBytes: MEDIA_MAX_BYTES,
    });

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
          storage_key: image.key,
          position: (last._max.position ?? -1) + 1,
          width: image.width,
          height: image.height,
          variants: image.widths,
          size_bytes: image.size,
          sha256: image.sha256,
        },
      });
    });
    try {
      await this.images.stage(image);
    } catch (error) {
      await this.prisma.event_media.update({
        where: { id: row.id },
        data: {
          status: event_media_status.rejected,
          rejected_reason: 'STORAGE',
        },
      });
      throw error;
    }
    await this.scan(row, [...image.files.values()]);
    const fresh = await this.prisma.event_media.findUniqueOrThrow({
      where: { id: row.id },
    });
    return this.view(fresh, true);
  }

  /** Analyse (pipeline commun) : sain → zone publique ; infecté → supprimé ; sinon nouvel essai. */
  private async scan(
    row: {
      id: number;
      storage_key: string;
      variants: unknown;
      created_at: Date;
      scan_attempts: number;
    },
    buffers?: Buffer[],
  ) {
    // C2 : la ligne en quarantaine appartient à ce pipeline. Ses écritures ne valent que si
    // elle y est ENCORE (photo retirée entre-temps : jamais remise en service ni requalifiée)
    const update = async (data: ScanUpdate) =>
      (
        await this.prisma.event_media.updateMany({
          where: { id: row.id, status: event_media_status.quarantined },
          data,
        })
      ).count > 0;
    const widths = widthsOf(row.variants);
    await this.images.scan(
      {
        key: row.storage_key,
        widths,
        createdAt: row.created_at,
        attempts: row.scan_attempts,
      },
      async (data) => {
        await update(data);
      },
      async () => {
        const promoted = await update({
          status: event_media_status.available,
          next_scan_at: null,
          scan_claim: null,
        });
        // Retirée pendant l'analyse : le pipeline supprime lui-même les fichiers qu'il détient
        if (!promoted) await this.images.removeFiles(row.storage_key, widths);
      },
      buffers,
    );
  }

  /** Reprise des analyses en attente (réservation par jeton : un seul traitement par photo). */
  async rescan(now = new Date()) {
    const due = await this.prisma.event_media.findMany({
      where: {
        status: event_media_status.quarantined,
        next_scan_at: { lte: now },
      },
      select: {
        id: true,
        storage_key: true,
        variants: true,
        created_at: true,
        scan_attempts: true,
      },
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
      try {
        await this.scan(m);
        done++;
      } catch (error) {
        // Une photo en échec (fichier absent, erreur disque) ne bloque jamais les suivantes :
        // réservation libérée, nouvel essai plus tard, statut inchangé
        this.logger.warn(
          `Analyse de la photo ${m.id} reportée : ${(error as { code?: string }).code ?? 'ERREUR'}`,
        );
        await this.prisma.event_media.updateMany({
          where: { id: m.id, scan_claim: claim },
          data: {
            scan_claim: null,
            next_scan_at: new Date(now.getTime() + RESCAN_FAILURE_DELAY_MS),
          },
        });
      }
    }
    return done;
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

  /**
   * Suppression : base puis disque. C2 : statut relu sous verrou de la ligne (sérialisé avec la
   * mise en service conditionnelle du pipeline). Photo déjà en service : fichiers retirés ici ;
   * encore en quarantaine : ils appartiennent au pipeline en cours, qui constate le retrait et
   * les supprime (sinon, balayage des orphelins).
   */
  async remove(mediaId: number, user: AuthUser) {
    const m = await this.owned(mediaId, user);
    const previous = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ status: event_media_status }[]>`
        SELECT status FROM event_media WHERE id = ${m.id} FOR UPDATE`;
      await tx.event_media.update({
        where: { id: m.id },
        data: { status: event_media_status.deleted, next_scan_at: null },
      });
      return locked?.status;
    });
    if (previous === event_media_status.available)
      await this.images.removeFiles(m.storage_key, widthsOf(m.variants));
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
    const width = pickWidth(m.variants, rawWidth);
    if (!width) throw new NotFoundException('Photo introuvable');
    const isPublic =
      m.event.status !== event_status.draft &&
      (!m.event.organization ||
        m.event.organization.status === organization_status.active);
    return {
      stream: this.images.stream(m.storage_key, width),
      cacheControl: isPublic ? 'public, max-age=3600' : 'private, no-store',
    };
  }

  /** Orphelins des zones `media` (balayage commun à toutes les images, voir le pipeline). */
  sweepOrphans() {
    return this.images.sweepOrphans();
  }
}
