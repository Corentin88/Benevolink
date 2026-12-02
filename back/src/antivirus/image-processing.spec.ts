import sharp from 'sharp';
import { FileRejectedError } from './file-inspection';
import {
  IMAGE_LIMITS,
  imageJobsRunning,
  processImage,
  targetSize,
} from './image-processing';
import { png } from './testing/fixtures';

const solid = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: '#4a7' },
  });

/** JPEG avec Exif complet : appareil, GPS, orientation. */
const jpegWithExif = (width: number, height: number, orientation = 1) =>
  solid(width, height)
    .withMetadata({ orientation })
    .withExifMerge({
      IFD0: { Make: 'Appareil', Model: 'Secret' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 51/1 0/1' },
    })
    .jpeg()
    .toBuffer();

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof FileRejectedError) return e.code;
    throw e;
  }
  return null;
};

jest.setTimeout(30_000);

describe('targetSize', () => {
  it('borne le plus grand côté, garde les proportions, jamais d’agrandissement', () => {
    expect(targetSize(4000, 3000, 2560)).toEqual({ width: 2560, height: 1920 });
    expect(targetSize(1000, 9000, 2560)).toEqual({ width: 284, height: 2560 });
    expect(targetSize(800, 600, 2560)).toEqual({ width: 800, height: 600 });
    expect(targetSize(9000, 1, 2560)).toEqual({ width: 2560, height: 1 });
  });
});

describe('processImage', () => {
  it('JPEG : redimensionné à 2560 px, Exif/GPS retirés', async () => {
    const input = await jpegWithExif(4000, 3000);
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await processImage(input, 'jpeg');
    expect([out.width, out.height]).toEqual([2560, 1920]);
    const meta = await sharp(out.buffer).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([2560, 1920]);
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(out.buffer.includes(Buffer.from('Secret'))).toBe(false);
  });

  it('orientation appliquée aux pixels puis abandonnée', async () => {
    const out = await processImage(await jpegWithExif(200, 100, 6), 'jpeg');
    expect([out.width, out.height]).toEqual([100, 200]);
    expect((await sharp(out.buffer).metadata()).orientation).toBeUndefined();
  });

  it('petite image : réencodée sans agrandissement', async () => {
    const out = await processImage(
      await solid(300, 200).webp().toBuffer(),
      'webp',
    );
    expect([out.width, out.height]).toEqual([300, 200]);
    expect((await sharp(out.buffer).metadata()).format).toBe('webp');
  });

  it('PNG : chunks texte retirés, format conservé', async () => {
    const input = png(40, 30);
    expect(input.includes(Buffer.from('Secret'))).toBe(true);
    const out = await processImage(input, 'png');
    expect([out.width, out.height]).toEqual([40, 30]);
    expect(out.buffer.includes(Buffer.from('Secret'))).toBe(false);
    expect((await sharp(out.buffer).metadata()).format).toBe('png');
  });

  it('WebP portrait très haut : côté max 2560', async () => {
    const out = await processImage(
      await solid(1000, 6000).webp().toBuffer(),
      'webp',
    );
    expect(out.height).toBe(2560);
    expect(out.width).toBe(427);
  });

  it('image corrompue ou tronquée refusée', async () => {
    const good = await solid(500, 500).jpeg().toBuffer();
    expect(
      await code(processImage(good.subarray(0, good.length / 2), 'jpeg')),
    ).toBe('IMAGE_INVALID');
    expect(await code(processImage(Buffer.from('pas une image'), 'png'))).toBe(
      'IMAGE_INVALID',
    );
    // En-tête valide, pixels illisibles
    expect(await code(processImage(png(20_000, 20_000), 'png'))).not.toBeNull();
  });

  it('format réel différent du format annoncé refusé', async () => {
    const webp = await solid(10, 10).webp().toBuffer();
    expect(await code(processImage(webp, 'jpeg'))).toBe('TYPE_MISMATCH');
  });

  it('dimensions excessives refusées avant décodage (côté et pixels)', async () => {
    const tall = await solid(1, 12_000).png().toBuffer();
    expect(await code(processImage(tall, 'png'))).toBe('IMAGE_TOO_LARGE');
    // 8 000 × 6 000 = 48 Mpx > 40 Mpx
    const huge = await solid(8000, 6000)
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(await code(processImage(huge, 'png'))).toBe('IMAGE_TOO_LARGE');
  });

  it('traitements simultanés bornés', async () => {
    const input = await solid(3000, 3000).jpeg().toBuffer();
    let peak = 0;
    const timer = setInterval(() => {
      peak = Math.max(peak, imageJobsRunning());
    }, 1);
    const results = await Promise.all(
      Array.from({ length: 6 }, () => processImage(input, 'jpeg')),
    );
    clearInterval(timer);
    expect(results.every((r) => r.width === 2560)).toBe(true);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(IMAGE_LIMITS.concurrency);
    expect(imageJobsRunning()).toBe(0);
  });
});

describe('version de libvips (images déposées par les utilisateurs)', () => {
  it('libvips >= 8.18.2 : correctifs CVE-2026-35590 (EXIF, lu dès metadata()) et CVE-2026-33327/35591', () => {
    const [major, minor, patch] = sharp.versions.vips.split('.').map(Number);
    expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(8_018_002);
  });
});
