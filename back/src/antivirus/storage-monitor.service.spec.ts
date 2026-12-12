import { Logger } from '@nestjs/common';
import type { PrismaService } from 'prisma/prisma.service';
import type { FileStorageService } from './file-storage.service';
import { StorageMonitorService, usage } from './storage-monitor.service';

describe('StorageMonitorService', () => {
  const aggregates = {
    event_media: { aggregate: jest.fn() },
    image_asset: { aggregate: jest.fn() },
    chat_attachment: { aggregate: jest.fn() },
    chat_evidence: { aggregate: jest.fn() },
    withdrawal_attachment: { aggregate: jest.fn() },
  };
  const monitor = new StorageMonitorService(
    aggregates as unknown as PrismaService,
    {} as FileStorageService,
  );
  const disk = usage(8192, 6144, 80);

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(monitor, 'disk').mockResolvedValue(disk);
    aggregates.event_media.aggregate.mockResolvedValue({
      _count: 2,
      _sum: { size_bytes: 4096 },
    });
    aggregates.image_asset.aggregate.mockResolvedValue({
      _count: 0,
      _sum: { size_bytes: null },
    });
    aggregates.chat_attachment.aggregate.mockResolvedValue({
      _count: 1,
      _sum: { size_bytes: 100 },
    });
    aggregates.chat_evidence.aggregate.mockResolvedValue({
      _count: { _all: 1, size_bytes: 1 },
      _sum: { size_bytes: 100 },
    });
    aggregates.withdrawal_attachment.aggregate.mockResolvedValue({
      _count: 1,
      _sum: { size: 762 },
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('sépare le disque, les catégories de fichiers et les justificatifs en base', async () => {
    expect(await monitor.snapshot()).toEqual({
      disk: { ...disk, usedBytes: 2048, usedPercent: 25 },
      usage: {
        eventGallery: { files: 2, bytes: 4096 },
        organizationAndAvatarImages: { files: 0, bytes: 0 },
        chatAttachments: { files: 1, bytes: 100 },
        moderationEvidence: { files: 1, bytes: 100 },
        justificationsInDatabase: { files: 1, bytes: 762 },
      },
    });
    expect(aggregates.chat_attachment.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { in: ['quarantined', 'available'] } },
      }),
    );
    expect(aggregates.withdrawal_attachment.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { purged_at: null, data: { not: null } },
      }),
    );
  });

  it('isole les erreurs et refuse un total de catégorie incomplet', async () => {
    jest.spyOn(monitor, 'disk').mockRejectedValue(new Error('statfs'));
    aggregates.event_media.aggregate.mockRejectedValue(new Error('aggregate'));
    aggregates.chat_evidence.aggregate.mockResolvedValue({
      _count: { _all: 2, size_bytes: 1 },
      _sum: { size_bytes: 100 },
    });

    const result = await monitor.snapshot();
    expect(result.disk).toBeNull();
    expect(result.usage.eventGallery).toBeNull();
    expect(result.usage.moderationEvidence).toBeNull();
    expect(result.usage.organizationAndAvatarImages).toEqual({
      files: 0,
      bytes: 0,
    });
    expect(result.usage.chatAttachments).toEqual({ files: 1, bytes: 100 });
  });
});
