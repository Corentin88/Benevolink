import sharp from 'sharp';
import { FileRejectedError, LIMITS, type FileFormat } from './file-inspection';

/**
 * Traitement serveur des images (lot 7g, correctif) : décodage borné, orientation appliquée,
 * redimensionnement (côté max 2560 px, jamais d'agrandissement), réencodage dans le même format.
 * Le fichier produit ne contient AUCUNE métadonnée (Exif, GPS, XMP, IPTC, ICC, commentaires) :
 * sharp ne recopie rien sans `withMetadata`/`keepMetadata`. Seul ce fichier réencodé est stocké,
 * mis en quarantaine puis analysé par l'antivirus : l'original n'est jamais écrit sur disque.
 *
 * Mémoire : cache libvips coupé, un fil libvips par image, au plus `IMAGE_LIMITS.concurrency`
 * traitements simultanés dans le processus (file d'attente au-delà), décodage refusé au-delà de
 * `LIMITS.maxImagePixels`, délai maximal par image. Une seule page lue (animations aplaties).
 */

export const IMAGE_LIMITS = {
  /** Côté maximal du fichier final */
  maxOutputSide: 2560,
  /** Traitements simultanés dans le processus */
  concurrency: 2,
  /** Délai maximal d'un traitement (secondes) */
  timeoutSeconds: 15,
  quality: { jpeg: 82, webp: 80 },
} as const;

export type ImageFormat = Extract<FileFormat, 'jpeg' | 'png' | 'webp'>;

export interface ProcessedImage {
  buffer: Buffer;
  width: number;
  height: number;
}

sharp.cache(false);
sharp.concurrency(1);

let running = 0;
const waiting: (() => void)[] = [];

async function slot<T>(job: () => Promise<T>): Promise<T> {
  if (running >= IMAGE_LIMITS.concurrency)
    await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** Nombre de traitements en cours (tests). */
export const imageJobsRunning = () => running;

const invalid = (): never => {
  throw new FileRejectedError('IMAGE_INVALID', 'Image illisible ou corrompue.');
};

/** Dimensions finales : bornées à `maxOutputSide`, proportions conservées, jamais agrandies. */
export function targetSize(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function processImage(
  input: Buffer,
  format: ImageFormat,
): Promise<ProcessedImage> {
  return slot(async () => {
    const options: sharp.SharpOptions = {
      limitInputPixels: LIMITS.maxImagePixels,
      failOn: 'error',
      sequentialRead: true,
      pages: 1,
    };
    let meta: sharp.Metadata;
    try {
      // En-tête seul (aucun décodage des pixels) : dimensions contrôlées avant toute allocation
      meta = await sharp(input, {
        ...options,
        limitInputPixels: false,
      }).metadata();
    } catch {
      return invalid();
    }
    const expected = format === 'jpeg' ? 'jpeg' : format;
    if (meta.format !== expected)
      throw new FileRejectedError(
        'TYPE_MISMATCH',
        'Le contenu du fichier ne correspond pas à son extension.',
      );
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (
      w < 1 ||
      h < 1 ||
      w > LIMITS.maxImageSide ||
      h > LIMITS.maxImageSide ||
      w * h > LIMITS.maxImagePixels
    )
      throw new FileRejectedError(
        'IMAGE_TOO_LARGE',
        'Image trop grande (dimensions).',
      );
    let pipeline = sharp(input, options)
      .timeout({ seconds: IMAGE_LIMITS.timeoutSeconds })
      .rotate() // orientation Exif appliquée aux pixels, puis métadonnées abandonnées
      .resize({
        width: IMAGE_LIMITS.maxOutputSide,
        height: IMAGE_LIMITS.maxOutputSide,
        fit: 'inside',
        withoutEnlargement: true,
      });
    pipeline =
      format === 'jpeg'
        ? pipeline.jpeg({ quality: IMAGE_LIMITS.quality.jpeg, mozjpeg: true })
        : format === 'png'
          ? pipeline.png({ compressionLevel: 9, effort: 7 })
          : pipeline.webp({ quality: IMAGE_LIMITS.quality.webp });
    try {
      const { data, info } = await pipeline.toBuffer({
        resolveWithObject: true,
      });
      if (
        info.width > IMAGE_LIMITS.maxOutputSide ||
        info.height > IMAGE_LIMITS.maxOutputSide
      )
        return invalid();
      return { buffer: data, width: info.width, height: info.height };
    } catch {
      return invalid();
    }
  });
}

/** Lot 8 : largeurs des variantes de la galerie des événements. */
export const VARIANT_WIDTHS = [400, 800, 1600, 2560] as const;
export type VariantWidth = (typeof VARIANT_WIDTHS)[number];

export interface ImageVariants {
  width: number;
  height: number;
  /** Largeur nominale → WebP (largeur réelle ≤ nominale, jamais d'agrandissement) */
  files: Map<VariantWidth, Buffer>;
}

/**
 * Variantes WebP 400 / 800 / 1600 / 2560 px d'une photo d'événement (6.15) : mêmes protections
 * que `processImage` (en-tête lu d'abord, bornes, délai, file de traitement, aucune métadonnée,
 * orientation appliquée). Aucune variante n'agrandit l'image : une photo de 1000 px produit 400,
 * 800 et une variante « 1600 » à 1000 px.
 */
export async function processVariants(
  input: Buffer,
  format: ImageFormat,
  /** Largeurs souhaitées (ordre croissant) : toutes par défaut ; avatar / logo : 400 et 800 */
  widths: readonly VariantWidth[] = VARIANT_WIDTHS,
): Promise<ImageVariants> {
  const base = await processImage(input, format);
  return slot(async () => {
    const files = new Map<VariantWidth, Buffer>();
    const longest = Math.max(base.width, base.height);
    for (const w of widths) {
      const target = Math.min(w, longest);
      try {
        const data = await sharp(base.buffer, { failOn: 'error', pages: 1 })
          .timeout({ seconds: IMAGE_LIMITS.timeoutSeconds })
          .resize({
            width: target,
            height: target,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: IMAGE_LIMITS.quality.webp })
          .toBuffer();
        files.set(w, data);
      } catch {
        return invalid();
      }
      if (w >= longest) break;
    }
    return { width: base.width, height: base.height, files };
  });
}
