/**
 * Visuels générés localement (SVG → JPEG / PNG / WebP, petits et grands), passés dans le
 * pipeline réel (`ImagePipelineService.prepare` : inspection du contenu, variantes WebP sans
 * métadonnées), écrits en zone `media` et déclarés `available` (contenu produit par la seed :
 * analyse antivirus non requise). Deux images restent en `quarantined` (zone
 * `media_quarantine`, analyse reprise par le backend).
 */
import { FileStorageService } from 'src/antivirus/file-storage.service';
import {
  ImagePipelineService,
  variantKey,
} from 'src/antivirus/image-pipeline.service';
import { MEDIA_MAX_BYTES } from 'src/discovery/event-media.service';
import {
  activeSlot,
  avatarPicture,
  IMAGE_RULES,
} from 'src/image-asset/image-asset.service';
import type { image_asset_purpose } from 'prisma/generated/prisma/enums';
import { ORGS } from './seed-data-orgs';
import { initials, makeImage, type ImageFormatOut } from './seed-files';
import type { SeedContext } from './seed-context';

const FORMATS: ImageFormatOut[] = ['jpeg', 'png', 'webp'];

async function prepared(
  ctx: SeedContext,
  label: string,
  width: number,
  height: number,
  maxBytes: number,
  widths?: readonly (400 | 800 | 1600 | 2560)[],
  round = false,
) {
  // PNG réservé aux petits visuels (taille du fichier source raisonnable)
  const format =
    width * height > 1_500_000
      ? ctx.rng.pick(['jpeg', 'webp'] as const)
      : ctx.rng.pick(FORMATS);
  const buffer = await makeImage(ctx.rng, {
    width,
    height,
    label,
    format,
    round,
  });
  return ctx.get(ImagePipelineService).prepare(
    {
      buffer,
      size: buffer.length,
      originalname: `visuel.${format === 'jpeg' ? 'jpg' : format}`,
    },
    { maxBytes, widths },
  );
}

async function store(
  ctx: SeedContext,
  image: Awaited<ReturnType<typeof prepared>>,
  zone: 'media' | 'media_quarantine',
) {
  const storage = ctx.get(FileStorageService);
  for (const [w, data] of image.files)
    await storage.write(zone, variantKey(image.key, w), data);
}

async function asset(
  ctx: SeedContext,
  purpose: image_asset_purpose,
  owner: { organizationId?: number; userId?: number },
  label: string,
  quarantined = false,
) {
  const rules = IMAGE_RULES[purpose];
  const dims =
    purpose === 'organization_cover'
      ? [2400, 900]
      : purpose === 'avatar'
        ? [ctx.rng.pick([300, 600, 1200]), 0]
        : [ctx.rng.pick([500, 1000]), 0];
  const image = await prepared(
    ctx,
    label,
    dims[0],
    dims[1] || dims[0],
    rules.maxBytes,
    rules.widths,
    purpose === 'avatar',
  );
  await store(ctx, image, quarantined ? 'media_quarantine' : 'media');
  const ownerId = owner.organizationId ?? owner.userId!;
  await ctx.prisma.image_asset.create({
    data: {
      purpose,
      organization_id: owner.organizationId ?? null,
      user_id: owner.userId ?? null,
      uploader_id: owner.userId ?? null,
      storage_key: image.key,
      status: quarantined ? 'quarantined' : 'available',
      active_slot: quarantined ? null : activeSlot(purpose, ownerId),
      width: image.width,
      height: image.height,
      variants: image.widths,
      size_bytes: image.size,
      sha256: image.sha256,
      next_scan_at: quarantined ? ctx.now : null,
    },
  });
  if (purpose === 'avatar' && !quarantined && owner.userId)
    await ctx.prisma.profil.updateMany({
      where: { user_id: owner.userId },
      data: { profil_picture: avatarPicture(image.key) },
    });
}

async function gallery(
  ctx: SeedContext,
  eventId: number,
  uploaderId: number,
  title: string,
  count: number,
  quarantineLast = false,
) {
  for (let i = 0; i < count; i++) {
    const quarantined = quarantineLast && i === count - 1;
    const big = i === 0 || ctx.rng.chance(0.3);
    const image = await prepared(
      ctx,
      i === 0 ? initials(title) || title.slice(0, 3) : `Photo ${i}`,
      big ? 3000 : 900,
      big ? 2000 : 600,
      MEDIA_MAX_BYTES,
    );
    await store(ctx, image, quarantined ? 'media_quarantine' : 'media');
    await ctx.prisma.event_media.create({
      data: {
        event_id: eventId,
        uploader_id: uploaderId,
        storage_key: image.key,
        status: quarantined ? 'quarantined' : 'available',
        position: i,
        alt:
          i === 0
            ? `Affiche : ${title}`.slice(0, 150)
            : ctx.rng.chance(0.5)
              ? `Bénévoles en action (${i})`
              : null,
        width: image.width,
        height: image.height,
        variants: image.widths,
        size_bytes: image.size,
        sha256: image.sha256,
        next_scan_at: quarantined ? ctx.now : null,
      },
    });
  }
}

export async function seedImages(ctx: SeedContext) {
  let assets = 0;
  for (const spec of ORGS) {
    const org = ctx.org(spec.key);
    const label = initials(spec.name);
    // Atelier Vélo : logo en cours d'analyse (quarantaine)
    if (spec.logo) {
      await asset(
        ctx,
        'organization_logo',
        { organizationId: org.id },
        label,
        spec.key === 'vélo',
      );
      assets++;
    }
    if (spec.cover) {
      await asset(
        ctx,
        'organization_cover',
        { organizationId: org.id },
        spec.name.slice(0, 28),
      );
      assets++;
    }
  }
  const users = [...ctx.users.values()].filter((_, i) => i % 3 === 0);
  for (const u of users) {
    await asset(
      ctx,
      'avatar',
      { userId: u.id },
      `${u.firstName[0]}${u.lastName[0]}`,
    );
    assets++;
  }
  // Galeries : festival (couverture + photos, une en quarantaine), puis une couverture sur 1 événement sur 3
  const festival = ctx.event('festival');
  await gallery(ctx, festival.id, festival.principalId, festival.name, 5, true);
  let galleries = 1;
  for (const [i, e] of ctx.events.entries()) {
    if (e.key === 'festival' || i % 3 !== 0) continue;
    await gallery(ctx, e.id, e.principalId, e.name, i % 9 === 0 ? 3 : 1);
    galleries++;
  }
  ctx.note(
    'Images',
    `${assets} logos/couvertures/avatars et ${galleries} galeries d’événements générés (2 images en quarantaine : logo Atelier Vélo, dernière photo du festival). Certaines associations et la plupart des événements restent sans image.`,
  );
}
