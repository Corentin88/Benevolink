import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { promises as fs } from 'node:fs';
import { PrismaService } from 'prisma/prisma.service';
import { event_media_status } from 'prisma/generated/prisma/enums';
import { FileStorageService } from './file-storage.service';

const TICK_MS = 15 * 60_000;

function measuredUsage(
  files: number,
  bytes: number | null,
  sizedFiles = files,
) {
  if (files === 0) return { files, bytes: 0 };
  if (
    bytes === null ||
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    sizedFiles !== files
  )
    return null;
  return { files, bytes };
}

/** Seuil d'alerte (pourcentage d'occupation du disque du stockage), 80 % par défaut. */
export function alertThreshold(
  raw = process.env.STORAGE_ALERT_PERCENT,
): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : 80;
}

export function usage(
  totalBytes: number,
  freeBytes: number,
  threshold: number,
) {
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedPercent =
    totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
  return {
    totalBytes,
    freeBytes,
    usedBytes,
    usedPercent,
    threshold,
    alert: usedPercent >= threshold,
  };
}

/**
 * Surveillance simple de l'espace disque du stockage (`FILE_STORAGE_DIR`) : mesure toutes les
 * 15 min, avertissement journalisé au franchissement du seuil (une fois, puis au retour sous le
 * seuil). La capacité reste celle du disque : rien n'est « illimité ». Répartition indicative par
 * usage d'après les métadonnées (octets réellement stockés).
 */
@Injectable()
export class StorageMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageMonitorService.name);
  private timer: NodeJS.Timeout | null = null;
  private alerted = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorageService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.check(), TICK_MS);
    this.timer.unref();
    void this.check();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async disk() {
    await fs.mkdir(this.storage.root, { recursive: true, mode: 0o700 });
    const s = await fs.statfs(this.storage.root);
    const total = s.blocks * s.bsize;
    const available = s.bavail * s.bsize;
    if (
      !Number.isSafeInteger(total) ||
      total <= 0 ||
      !Number.isSafeInteger(available) ||
      available < 0 ||
      available > total
    ) {
      throw new Error('Statistiques du disque indisponibles');
    }
    return usage(total, available, alertThreshold());
  }

  private async check() {
    try {
      const d = await this.disk();
      if (d.alert && !this.alerted)
        this.logger.warn(
          `Stockage occupé à ${d.usedPercent} % (seuil ${d.threshold} %) : libérer ou agrandir le disque`,
        );
      if (!d.alert && this.alerted)
        this.logger.log(`Stockage revenu sous le seuil (${d.usedPercent} %)`);
      this.alerted = d.alert;
    } catch {
      this.logger.warn('Mesure de l’espace disque impossible');
    }
  }

  /** Vue d'administration : disque + octets stockés par usage (lignes en service ou en attente). */
  async snapshot() {
    const live = {
      in: [event_media_status.available, event_media_status.quarantined],
    };
    const [disk, gallery, images, chat, evidence, justifications] =
      await Promise.all([
        this.measure('disque', () => this.disk()),
        this.measure('galeries', () =>
          this.prisma.event_media.aggregate({
            where: { status: live },
            _sum: { size_bytes: true },
            _count: true,
          }),
        ),
        this.measure('images', () =>
          this.prisma.image_asset.aggregate({
            where: { status: live },
            _sum: { size_bytes: true },
            _count: true,
          }),
        ),
        this.measure('pièces jointes', () =>
          this.prisma.chat_attachment.aggregate({
            where: { status: { in: ['quarantined', 'available'] } },
            _sum: { size_bytes: true },
            _count: true,
          }),
        ),
        this.measure('preuves', () =>
          this.prisma.chat_evidence.aggregate({
            where: { storage_key: { not: null } },
            _sum: { size_bytes: true },
            _count: { _all: true, size_bytes: true },
          }),
        ),
        this.measure('justificatifs', () =>
          this.prisma.withdrawal_attachment.aggregate({
            where: { purged_at: null, data: { not: null } },
            _sum: { size: true },
            _count: true,
          }),
        ),
      ]);
    return {
      disk,
      usage: {
        eventGallery:
          gallery && measuredUsage(gallery._count, gallery._sum.size_bytes),
        organizationAndAvatarImages:
          images && measuredUsage(images._count, images._sum.size_bytes),
        chatAttachments:
          chat && measuredUsage(chat._count, chat._sum.size_bytes),
        moderationEvidence:
          evidence &&
          measuredUsage(
            evidence._count._all,
            evidence._sum.size_bytes,
            evidence._count.size_bytes,
          ),
        // Justificatifs : stockés dans MariaDB, pas sur le disque du stockage
        justificationsInDatabase:
          justifications &&
          measuredUsage(justifications._count, justifications._sum.size),
      },
    };
  }

  private async measure<T>(
    label: string,
    read: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await read();
    } catch {
      this.logger.warn(`Mesure du stockage indisponible : ${label}`);
      return null;
    }
  }
}
