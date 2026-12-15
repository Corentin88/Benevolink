import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Prisma } from 'prisma/generated/prisma/client';
import type { PrismaService } from 'prisma/prisma.service';
import { AntivirusService } from 'src/antivirus/antivirus.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import {
  ImagePipelineService,
  variantKey,
} from 'src/antivirus/image-pipeline.service';
import { activeSlot, IMAGE_RULES } from 'src/image-asset/image-asset.service';
import { Rng } from 'src/seed/seed-context';
import { makeImage } from 'src/seed/seed-files';
import { CommandError } from './private-command';

export async function assertDemoStorage() {
  const path = process.env.FILE_STORAGE_DIR;
  if (!path) throw new CommandError('FILE_STORAGE_DIR doit être défini.');
  const directory = await realpath(path);
  const local = process.argv.includes('--local-test');
  if (
    local
      ? basename(directory) !== 'public-demo-test'
      : directory !== '/data/files'
  )
    throw new CommandError(
      'Le dossier de stockage dédié attendu est introuvable.',
    );
}

export class DemoImages {
  private readonly storage = new FileStorageService();
  private readonly pipeline: ImagePipelineService;

  constructor(prisma: PrismaService) {
    this.pipeline = new ImagePipelineService(
      prisma,
      this.storage,
      new AntivirusService(),
    );
  }

  private async create(seed: number) {
    const buffer = await makeImage(new Rng(seed), {
      width: 800,
      height: 448,
      format: 'webp',
      label: '',
    });
    const image = await this.pipeline.prepare(
      { buffer, size: buffer.length, originalname: 'illustration.webp' },
      { maxBytes: IMAGE_RULES.organization_cover.maxBytes, widths: [400, 800] },
    );
    if (image.size > 64 * 1024)
      throw new CommandError('Une illustration fictive dépasse 64 Kio.');
    // Illustration raster produite localement, jamais un fichier issu d'un visiteur.
    // Le balayage existant des fichiers orphelins traite les arrêts entre écriture et commit.
    for (const [width, content] of image.files)
      await this.storage.write('media', variantKey(image.key, width), content);
    return {
      storage_key: image.key,
      status: 'available' as const,
      width: image.width,
      height: image.height,
      variants: image.widths,
      size_bytes: image.size,
      sha256: image.sha256,
    };
  }

  async organization(
    tx: Prisma.TransactionClient,
    id: number,
    owner: number,
    series: number,
  ) {
    const slot = activeSlot('organization_cover', id);
    if (await tx.image_asset.count({ where: { active_slot: slot } })) return;
    await tx.image_asset.create({
      data: {
        ...(await this.create(series)),
        purpose: 'organization_cover',
        organization_id: id,
        uploader_id: owner,
        active_slot: slot,
      },
    });
  }

  async event(
    tx: Prisma.TransactionClient,
    id: number,
    owner: number,
    series: number,
  ) {
    await tx.event_media.create({
      data: {
        ...(await this.create(series)),
        event_id: id,
        uploader_id: owner,
        alt: 'Illustration de cet événement fictif',
      },
    });
  }
}
