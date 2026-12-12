import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  event_media_status,
  image_asset_purpose,
  organization_status,
} from 'prisma/generated/prisma/enums';
import {
  ImagePipelineService,
  pickWidth,
  widthsOf,
  type ScanUpdate,
  type UploadedImage,
} from 'src/antivirus/image-pipeline.service';
import type { VariantWidth } from 'src/antivirus/image-processing';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';

const MB = 1024 * 1024;
const TICK_MS = 60_000;
/** Analyse interrompue (arrêt pendant le traitement) : reprise après ce délai */
const STALLED_MS = 10 * 60_000;

/** Règles par usage : taille du fichier source, variantes produites. */
export const IMAGE_RULES: Record<
  image_asset_purpose,
  { maxBytes: number; widths: readonly VariantWidth[] }
> = {
  organization_logo: { maxBytes: 5 * MB, widths: [400, 800] },
  organization_cover: { maxBytes: 10 * MB, widths: [400, 800, 1600] },
  avatar: { maxBytes: 5 * MB, widths: [400, 800] },
};

export type OrganizationImageKind = 'logo' | 'cover';
export const ORGANIZATION_PURPOSE = {
  logo: 'organization_logo',
  cover: 'organization_cover',
} as const satisfies Record<OrganizationImageKind, image_asset_purpose>;

/** Une image en service par usage et propriétaire (colonne unique `active_slot`). */
export function activeSlot(purpose: image_asset_purpose, ownerId: number) {
  return `${purpose}:${ownerId}`;
}

/** Chemin public (relatif à l'API) d'une image en service ; `/w/<largeur>` à ajouter. */
export const imageSrc = (key: string) => `/images/${key}`;

/** Valeur stockée dans `profil.profil_picture` pour un avatar téléversé (lecture inchangée). */
export const avatarPicture = (key: string) => `${imageSrc(key)}/w/400`;

type Owner =
  | { purpose: 'avatar'; userId: number }
  | {
      purpose: 'organization_logo' | 'organization_cover';
      organizationId: number;
    };

type Row = Prisma.image_assetGetPayload<object>;

const ownerId = (o: Owner) =>
  o.purpose === 'avatar' ? o.userId : o.organizationId;
const ownerWhere = (o: Owner): Prisma.image_assetWhereInput =>
  o.purpose === 'avatar'
    ? { purpose: o.purpose, user_id: o.userId }
    : { purpose: o.purpose, organization_id: o.organizationId };

const LIVE = [event_media_status.quarantined, event_media_status.available];

/** Vue d'une image : `src` seulement lorsqu'elle est en service. */
export function imageView(row: {
  id: number;
  purpose: image_asset_purpose;
  status: event_media_status;
  storage_key: string;
  width: number;
  height: number;
  variants: unknown;
  rejected_reason?: string | null;
}) {
  const available = row.status === event_media_status.available;
  return {
    id: row.id,
    purpose: row.purpose,
    status: row.status,
    src: available ? imageSrc(row.storage_key) : null,
    variants: widthsOf(row.variants),
    width: row.width,
    height: row.height,
    rejectedReason: row.rejected_reason ?? null,
  };
}

/**
 * Logo / couverture d'association et avatar (recette UX). Même pipeline que la galerie
 * d'événement (contrôle du contenu, Sharp sans métadonnées, quarantaine, ClamAV). Une image en
 * service par usage : la nouvelle remplace l'ancienne seulement une fois analysée saine (verrou de
 * la ligne propriétaire, unicité `active_slot`). Fichiers supprimés après la base ; les restes
 * éventuels sont repris par le balayage commun des orphelins.
 */
@Injectable()
export class ImageAssetService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImageAssetService.name);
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
    } catch {
      this.logger.warn('Analyse des images interrompue');
    } finally {
      this.running = false;
    }
  }

  // ── Associations ─────────────────────────────────────────────────────────────────────────

  /** Mêmes droits que la modification de la fiche : équipe ou admin ; suspendue = admin seul. */
  private async assertOrganization(organizationId: number, user: AuthUser) {
    const org = await this.access.assertCanManageOrganization(
      organizationId,
      user,
    );
    if (
      org.status === organization_status.suspended &&
      !this.access.isAdmin(user)
    )
      throw new ForbiddenException(
        'Association suspendue : modification impossible',
      );
  }

  async organizationImages(organizationId: number, user: AuthUser) {
    await this.access.assertCanManageOrganization(organizationId, user);
    const rows = await this.prisma.image_asset.findMany({
      where: { organization_id: organizationId, status: { in: LIVE } },
      orderBy: { id: 'desc' },
    });
    const legacy = await this.prisma.media_association.count({
      where: { organization_id: organizationId, event_id: null },
    });
    const pick = (purpose: image_asset_purpose) => {
      const active = rows.find(
        (r) => r.purpose === purpose && r.active_slot !== null,
      );
      const pending = rows.find(
        (r) =>
          r.purpose === purpose && r.status === event_media_status.quarantined,
      );
      return {
        active: active ? imageView(active) : null,
        pending: pending ? imageView(pending) : null,
      };
    };
    return {
      logo: pick(image_asset_purpose.organization_logo),
      cover: pick(image_asset_purpose.organization_cover),
      legacyCount: legacy,
      rules: {
        logo: IMAGE_RULES.organization_logo.maxBytes,
        cover: IMAGE_RULES.organization_cover.maxBytes,
      },
    };
  }

  async uploadOrganization(
    organizationId: number,
    kind: OrganizationImageKind,
    user: AuthUser,
    file: UploadedImage | undefined,
  ) {
    await this.assertOrganization(organizationId, user);
    return this.upload(
      { purpose: ORGANIZATION_PURPOSE[kind], organizationId },
      user.userId,
      file,
    );
  }

  async removeOrganization(
    organizationId: number,
    kind: OrganizationImageKind,
    user: AuthUser,
  ) {
    await this.assertOrganization(organizationId, user);
    await this.remove({ purpose: ORGANIZATION_PURPOSE[kind], organizationId });
    return { deleted: true };
  }

  /**
   * Anciennes images par URL (avant téléversement) : retrait explicite par l'équipe. Aucune URL
   * n'est téléchargée ; seules les références de l'association (hors événements) sont supprimées.
   */
  async removeLegacyOrganization(organizationId: number, user: AuthUser) {
    await this.assertOrganization(organizationId, user);
    const { count } = await this.prisma.media_association.deleteMany({
      where: { organization_id: organizationId, event_id: null },
    });
    return { deleted: count };
  }

  // ── Avatar ──────────────────────────────────────────────────────────────────────────────

  async myAvatar(user: AuthUser) {
    const rows = await this.prisma.image_asset.findMany({
      where: {
        ...ownerWhere({ purpose: 'avatar', userId: user.userId }),
        status: { in: LIVE },
      },
      orderBy: { id: 'desc' },
    });
    const active = rows.find((r) => r.active_slot !== null);
    const pending = rows.find(
      (r) => r.status === event_media_status.quarantined,
    );
    return {
      active: active ? imageView(active) : null,
      pending: pending ? imageView(pending) : null,
      maxBytes: IMAGE_RULES.avatar.maxBytes,
    };
  }

  uploadAvatar(user: AuthUser, file: UploadedImage | undefined) {
    return this.upload(
      { purpose: 'avatar', userId: user.userId },
      user.userId,
      file,
    );
  }

  async removeAvatar(user: AuthUser) {
    await this.remove({ purpose: 'avatar', userId: user.userId });
    return { deleted: true };
  }

  // ── Lecture ─────────────────────────────────────────────────────────────────────────────

  /**
   * Variante d'une image EN SERVICE, par jeton (clé de stockage aléatoire de 128 bits). Le jeton
   * n'est transmis que par les routes qui appliquent déjà la visibilité de la fiche ou du profil ;
   * remplacée ou supprimée, l'image n'est plus servie.
   */
  async content(key: string, rawWidth: number) {
    if (!/^[a-f0-9]{32}$/.test(key))
      throw new NotFoundException('Image introuvable');
    const row = await this.prisma.image_asset.findFirst({
      where: {
        storage_key: key,
        status: event_media_status.available,
        active_slot: { not: null },
      },
      select: { storage_key: true, variants: true },
    });
    const width = row ? pickWidth(row.variants, rawWidth) : undefined;
    if (!row || !width) throw new NotFoundException('Image introuvable');
    return this.images.stream(row.storage_key, width);
  }

  // ── Cycle de vie commun ─────────────────────────────────────────────────────────────────

  private lockOwner(tx: Prisma.TransactionClient, owner: Owner) {
    return owner.purpose === 'avatar'
      ? tx.$queryRaw`SELECT id FROM user WHERE id = ${owner.userId} FOR UPDATE`
      : tx.$queryRaw`SELECT id FROM organization WHERE id = ${owner.organizationId} FOR UPDATE`;
  }

  private async upload(
    owner: Owner,
    uploaderId: number,
    file: UploadedImage | undefined,
  ) {
    const rules = IMAGE_RULES[owner.purpose];
    const image = await this.images.prepare(file, rules);
    // Un seul envoi en attente par usage : l'envoi précédent non analysé est abandonné
    const row = await this.prisma.$transaction(async (tx) => {
      await this.lockOwner(tx, owner);
      const dropped = await tx.image_asset.findMany({
        where: { ...ownerWhere(owner), status: event_media_status.quarantined },
      });
      if (dropped.length)
        await tx.image_asset.updateMany({
          where: { id: { in: dropped.map((d) => d.id) } },
          data: { status: event_media_status.deleted, next_scan_at: null },
        });
      const row = await tx.image_asset.create({
        data: {
          purpose: owner.purpose,
          organization_id:
            owner.purpose === 'avatar' ? null : owner.organizationId,
          user_id: owner.purpose === 'avatar' ? owner.userId : null,
          uploader_id: uploaderId,
          storage_key: image.key,
          width: image.width,
          height: image.height,
          variants: image.widths,
          size_bytes: image.size,
          sha256: image.sha256,
        },
      });
      return row;
    });
    // C2 : les fichiers d'un envoi abandonné ne sont PAS retirés ici. Une ligne en quarantaine
    // appartient à son pipeline (envoi ou reprise en cours) : il constate l'abandon à la mise
    // en service et retire lui-même ses fichiers ; sans pipeline actif (arrêt brutal), le
    // balayage des orphelins s'en charge (ligne non vivante).
    try {
      await this.images.stage(image);
    } catch (error) {
      await this.prisma.image_asset.update({
        where: { id: row.id },
        data: {
          status: event_media_status.rejected,
          rejected_reason: 'STORAGE',
        },
      });
      throw error;
    }
    await this.scan(row, owner, [...image.files.values()]);
    return imageView(
      await this.prisma.image_asset.findUniqueOrThrow({
        where: { id: row.id },
      }),
    );
  }

  private async scan(row: Row, owner: Owner, buffers?: Buffer[]) {
    // C2 : écritures du pipeline sur la ligne ENCORE en quarantaine seulement (jamais de
    // retour d'une image remplacée ou retirée entre-temps vers « infectée » ou « à réessayer »)
    const update = async (data: ScanUpdate) => {
      await this.prisma.image_asset.updateMany({
        where: { id: row.id, status: event_media_status.quarantined },
        data,
      });
    };
    await this.images.scan(
      {
        key: row.storage_key,
        widths: widthsOf(row.variants),
        createdAt: row.created_at,
        attempts: row.scan_attempts,
      },
      update,
      () => this.activate(row, owner),
      buffers,
    );
  }

  /** Mise en service sous verrou du propriétaire : l'image précédente est retirée. */
  private async activate(row: Row, owner: Owner) {
    const slot = activeSlot(owner.purpose, ownerId(owner));
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockOwner(tx, owner);
      const current = await tx.image_asset.findUnique({
        where: { id: row.id },
      });
      // Supprimée ou remplacée pendant l'analyse : jamais mise en service
      if (current?.status !== event_media_status.quarantined)
        return { activated: false, previous: null };
      const previous = await tx.image_asset.findUnique({
        where: { active_slot: slot },
      });
      if (previous)
        await tx.image_asset.update({
          where: { id: previous.id },
          data: { status: event_media_status.deleted, active_slot: null },
        });
      await tx.image_asset.update({
        where: { id: row.id },
        data: {
          status: event_media_status.available,
          active_slot: slot,
          next_scan_at: null,
          scan_claim: null,
        },
      });
      if (owner.purpose === 'avatar')
        await tx.profil.updateMany({
          where: { user_id: owner.userId },
          data: { profil_picture: avatarPicture(row.storage_key) },
        });
      return { activated: true, previous };
    });
    if (!result.activated)
      await this.images.removeFiles(row.storage_key, widthsOf(row.variants));
    if (result.previous)
      await this.images.removeFiles(
        result.previous.storage_key,
        widthsOf(result.previous.variants),
      );
  }

  private async remove(owner: Owner) {
    const rows = await this.prisma.$transaction(async (tx) => {
      await this.lockOwner(tx, owner);
      const rows = await tx.image_asset.findMany({
        where: { ...ownerWhere(owner), status: { in: LIVE } },
      });
      if (rows.length)
        await tx.image_asset.updateMany({
          where: { id: { in: rows.map((r) => r.id) } },
          data: {
            status: event_media_status.deleted,
            active_slot: null,
            next_scan_at: null,
          },
        });
      // Avatar retiré : retour à l'avatar par défaut (une ancienne URL externe est conservée)
      if (owner.purpose === 'avatar')
        await tx.profil.updateMany({
          where: {
            user_id: owner.userId,
            profil_picture: { startsWith: '/images/' },
          },
          data: { profil_picture: null },
        });
      return rows;
    });
    // C2 : seules les images DÉJÀ en service sont retirées du disque ici. Un envoi encore en
    // quarantaine appartient à son pipeline, qui constate le retrait et supprime ses fichiers.
    for (const r of rows)
      if (r.status === event_media_status.available)
        await this.images.removeFiles(r.storage_key, widthsOf(r.variants));
  }

  /** Reprise des analyses en attente ou interrompues (réservation par jeton). */
  async rescan(now = new Date()) {
    const due = await this.prisma.image_asset.findMany({
      where: {
        status: event_media_status.quarantined,
        OR: [
          { next_scan_at: { lte: now } },
          {
            next_scan_at: null,
            created_at: { lt: new Date(now.getTime() - STALLED_MS) },
          },
        ],
      },
      take: 20,
    });
    let done = 0;
    for (const row of due) {
      // Jeton libre, ou réservé par un traitement interrompu depuis plus de 10 min
      const { count } = await this.prisma.image_asset.updateMany({
        where: {
          id: row.id,
          status: event_media_status.quarantined,
          OR: [
            { scan_claim: null },
            { updated_at: { lt: new Date(now.getTime() - STALLED_MS) } },
          ],
        },
        data: { scan_claim: randomUUID() },
      });
      if (!count) continue;
      const owner: Owner =
        row.purpose === image_asset_purpose.avatar
          ? { purpose: 'avatar', userId: row.user_id! }
          : { purpose: row.purpose, organizationId: row.organization_id! };
      try {
        await this.scan(row, owner);
        done++;
      } catch (error) {
        // Une image en échec (fichier absent, erreur disque) ne bloque jamais les suivantes
        this.logger.warn(
          `Analyse de l'image ${row.id} reportée : ${(error as { code?: string }).code ?? 'ERREUR'}`,
        );
        await this.prisma.image_asset.updateMany({
          where: { id: row.id, status: event_media_status.quarantined },
          data: {
            scan_claim: null,
            next_scan_at: new Date(now.getTime() + STALLED_MS),
          },
        });
      }
    }
    return done;
  }

  /** Anonymisation (dans la transaction du compte) : avatar hors service, fichiers repris par le balayage. */
  static async anonymize(tx: Prisma.TransactionClient, userId: number) {
    await tx.image_asset.updateMany({
      where: { user_id: userId, status: { in: LIVE } },
      data: {
        status: event_media_status.deleted,
        active_slot: null,
        next_scan_at: null,
      },
    });
  }
}
