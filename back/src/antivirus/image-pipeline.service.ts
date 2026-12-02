import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from 'prisma/prisma.service';
import { event_media_status } from 'prisma/generated/prisma/enums';
import {
  AntivirusService,
  nextScanDelay,
  SCAN_GIVE_UP_MS,
} from './antivirus.service';
import { AntivirusUnavailableError } from './clamd';
import { FileRejectedError, inspectFile } from './file-inspection';
import { FileStorageService } from './file-storage.service';
import {
  processVariants,
  VARIANT_WIDTHS,
  type ImageFormat,
  type VariantWidth,
} from './image-processing';

/** Fichier reçu (multer, mémoire) */
export interface UploadedImage {
  buffer: Buffer;
  size: number;
  originalname?: string;
}

/** Image contrôlée et réencodée, prête à être mise en quarantaine. */
export interface PreparedImage {
  key: string;
  widths: VariantWidth[];
  files: Map<VariantWidth, Buffer>;
  width: number;
  height: number;
  /** Octets réellement stockés (toutes variantes) */
  size: number;
  sha256: string;
}

/** Colonnes d'analyse communes à `event_media` et `image_asset`. */
export interface ScanUpdate {
  status?: event_media_status;
  rejected_reason?: string;
  next_scan_at?: Date | null;
  scan_claim?: string | null;
  scan_attempts?: { increment: number };
}

export const ORPHAN_GRACE_MS = 3_600_000;

export const variantKey = (key: string, w: VariantWidth) => `${key}-w${w}`;

export const widthsOf = (raw: unknown): VariantWidth[] =>
  Array.isArray(raw)
    ? raw.filter((w): w is VariantWidth =>
        (VARIANT_WIDTHS as readonly number[]).includes(w as number),
      )
    : [];

/** Variante servie : la plus petite au moins aussi large que demandé, sinon la plus grande. */
export function pickWidth(raw: unknown, requested: number) {
  const widths = widthsOf(raw).sort((a, b) => a - b);
  return widths.find((w) => w >= requested) ?? widths[widths.length - 1];
}

const badRequest = (message: string, code: string) =>
  new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code,
  });

/**
 * Pipeline commun des images publiques (galerie d'événement, logo / couverture d'association,
 * avatar) : contenu réel contrôlé (`inspectFile`), réencodage Sharp en variantes WebP sans
 * métadonnées, quarantaine `media_quarantine`, ClamAV, promotion en zone `media`. Les tables
 * propriétaires (`event_media`, `image_asset`) gardent leurs règles d'accès ; le balayage des
 * orphelins de ces deux zones est fait ICI, une seule fois, en tenant compte des deux tables.
 */
@Injectable()
export class ImagePipelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorageService,
    private readonly antivirus: AntivirusService,
  ) {}

  /** Contrôles et réencodage, AVANT toute écriture (fichier refusé = 400 explicite). */
  async prepare(
    file: UploadedImage | undefined,
    opts: { maxBytes: number; widths?: readonly VariantWidth[] },
  ): Promise<PreparedImage> {
    if (!file?.buffer?.length)
      throw badRequest('Fichier manquant.', 'FILE_EMPTY');
    if (file.size > opts.maxBytes)
      throw badRequest(
        `Image de ${Math.round(opts.maxBytes / 1024 / 1024)} Mo au plus.`,
        'FILE_TOO_LARGE',
      );
    let variants: Awaited<ReturnType<typeof processVariants>>;
    try {
      const inspected = inspectFile(file.buffer, file.originalname ?? '', [
        'jpeg',
        'png',
        'webp',
      ]);
      variants = await processVariants(
        inspected.buffer,
        inspected.format as ImageFormat,
        opts.widths,
      );
    } catch (error) {
      if (error instanceof FileRejectedError)
        throw badRequest(error.message, error.code);
      throw error;
    }
    const widths = [...variants.files.keys()];
    return {
      key: this.storage.newKey(),
      widths,
      files: variants.files,
      width: variants.width,
      height: variants.height,
      size: [...variants.files.values()].reduce((s, b) => s + b.length, 0),
      sha256: createHash('sha256')
        .update(variants.files.get(widths[widths.length - 1])!)
        .digest('hex'),
    };
  }

  /** Écriture en quarantaine ; en cas d'échec, rien ne reste sur le disque. */
  async stage(image: PreparedImage) {
    try {
      for (const [w, data] of image.files)
        await this.storage.write(
          'media_quarantine',
          variantKey(image.key, w),
          data,
        );
    } catch (error) {
      await this.removeFiles(image.key, image.widths);
      throw error;
    }
  }

  /**
   * Analyse des variantes en quarantaine. Sain : déplacement en zone `media`, `promote` appelé
   * (mise en service par la table propriétaire). Détecté : fichiers supprimés. Antivirus
   * indisponible : nouvel essai planifié, abandon (fichiers supprimés) après 24 h.
   *
   * C2 — propriété des fichiers : tant que la ligne est en quarantaine, ses fichiers appartiennent
   * au pipeline qui la traite. Un remplacement ou un retrait concurrent change seulement le
   * statut en base ; `update` et `promote` n'agissent que sur une ligne ENCORE en quarantaine, et
   * `promote` supprime lui-même les fichiers d'une ligne retirée entre-temps. Personne d'autre ne
   * déplace ni ne supprime ces fichiers (sinon : ENOENT ici, ou ligne servie sans fichiers).
   */
  async scan(
    row: {
      key: string;
      widths: VariantWidth[];
      createdAt: Date;
      attempts: number;
    },
    update: (data: ScanUpdate) => Promise<void>,
    promote: () => Promise<void>,
    buffers?: Buffer[],
  ): Promise<'available' | 'infected' | 'retry' | 'rejected'> {
    const now = new Date();
    try {
      const contents =
        buffers ??
        (await Promise.all(
          row.widths.map((w) =>
            this.storage.read('media_quarantine', variantKey(row.key, w)),
          ),
        ));
      for (const content of contents) {
        const verdict = await this.antivirus.scan(content);
        if (verdict.status !== 'clean') {
          await update({
            status: event_media_status.infected,
            rejected_reason: 'INFECTED',
            next_scan_at: null,
          });
          await this.removeFiles(row.key, row.widths);
          return 'infected';
        }
      }
      for (const w of row.widths)
        await this.storage.move(
          'media_quarantine',
          'media',
          variantKey(row.key, w),
        );
      await promote();
      return 'available';
    } catch (error) {
      if (!(error instanceof AntivirusUnavailableError)) throw error;
      if (now.getTime() - row.createdAt.getTime() >= SCAN_GIVE_UP_MS) {
        await update({
          status: event_media_status.rejected,
          rejected_reason: 'SCAN_UNAVAILABLE',
          next_scan_at: null,
        });
        await this.removeFiles(row.key, row.widths);
        return 'rejected';
      }
      await update({
        scan_attempts: { increment: 1 },
        next_scan_at: new Date(now.getTime() + nextScanDelay(row.attempts)),
        scan_claim: null,
      });
      return 'retry';
    }
  }

  async removeFiles(key: string, widths: VariantWidth[]) {
    for (const w of widths) {
      await this.storage.remove('media_quarantine', variantKey(key, w));
      await this.storage.remove('media', variantKey(key, w));
    }
  }

  stream(key: string, width: VariantWidth) {
    return this.storage.stream('media', variantKey(key, width));
  }

  /**
   * Fichiers des zones `media` / `media_quarantine` sans ligne vivante correspondante (abandon,
   * crash, suppression, anonymisation) : supprimés après un délai de grâce. Vivante = disponible
   * (zone `media`) ou en quarantaine (zone `media_quarantine`), dans `event_media` OU `image_asset`.
   */
  async sweepOrphans() {
    let removed = 0;
    for (const area of ['media', 'media_quarantine'] as const) {
      const status =
        area === 'media'
          ? event_media_status.available
          : event_media_status.quarantined;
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
        const where = { storage_key: { in: chunk }, status };
        const select = { storage_key: true } as const;
        const [events, assets] = await Promise.all([
          this.prisma.event_media.findMany({ where, select }),
          this.prisma.image_asset.findMany({ where, select }),
        ]);
        const live = new Set([...events, ...assets].map((r) => r.storage_key));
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
