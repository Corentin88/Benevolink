import { HttpException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from 'prisma/prisma.service';
import { organization_status, user_role } from 'prisma/generated/prisma/enums';
import { AntivirusService } from 'src/antivirus/antivirus.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import {
  ImagePipelineService,
  variantKey,
} from 'src/antivirus/image-pipeline.service';
import { fakeClamd } from 'src/antivirus/testing/fake-clamd';
import { png } from 'src/antivirus/testing/fixtures';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { blockAt } from 'src/testing/concurrency';
import { ImageAssetService } from './image-asset.service';

const SUFFIX = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const mailOf = (n: string) => `${n}.img.${SUFFIX}@test.fr`;
const file = (name: string, b: Buffer) => ({
  originalname: name,
  size: b.length,
  buffer: b,
});
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('Échec attendu');
};

type Name = 'owner' | 'manager' | 'outsider' | 'admin';

describe('Images d’association et avatars (intégration)', () => {
  let prisma: PrismaService;
  let images: ImageAssetService;
  let pipeline: ImagePipelineService;
  let storage: FileStorageService;
  let clamd: Awaited<ReturnType<typeof fakeClamd>>;
  let verdict: () => string | null = () => 'stream: OK';
  const users: Record<Name, AuthUser> = {} as never;
  let org: number;
  let suspended: number;
  let address: number;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.img.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true },
    });
    await prisma.image_asset.deleteMany({
      where: {
        OR: [
          { user_id: { in: ids } },
          { organization_id: { in: orgs.map((o) => o.id) } },
        ],
      },
    });
    await prisma.media_association.deleteMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.organization_manager.deleteMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (address) await prisma.address.deleteMany({ where: { id: address } });
  };

  const row = (id: number) =>
    prisma.image_asset.findUniqueOrThrow({ where: { id } });
  const onDisk = (key: string, w: 400 | 800 | 1600) =>
    storage.exists('media', variantKey(key, w));

  beforeAll(async () => {
    process.env.FILE_STORAGE_DIR = mkdtempSync(
      join(tmpdir(), 'benevolink-img-'),
    );
    clamd = await fakeClamd(() => verdict());
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(clamd.port);
    process.env.CLAMAV_TIMEOUT_MS = '2000';
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ResourceAccessService,
        AntivirusService,
        FileStorageService,
        ImagePipelineService,
        ImageAssetService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    images = moduleRef.get(ImageAssetService);
    pipeline = moduleRef.get(ImagePipelineService);
    storage = moduleRef.get(FileStorageService);
    await purge();
    for (const name of ['owner', 'manager', 'outsider', 'admin'] as Name[]) {
      const role = name === 'admin' ? user_role.admin : user_role.volunteer;
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
          email_verified_at: new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = { userId: u.id, role, emailVerified: true };
    }
    address = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    org = (
      await prisma.organization.create({
        data: {
          name: `Asso img ${SUFFIX}`,
          description: 'x',
          user_id: users.owner.userId,
          address_id: address,
          organization_manager: { create: { user_id: users.manager.userId } },
        },
      })
    ).id;
    suspended = (
      await prisma.organization.create({
        data: {
          name: `Suspendue img ${SUFFIX}`,
          description: 'x',
          user_id: users.owner.userId,
          address_id: address,
          status: organization_status.suspended,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await purge();
    await clamd.close();
    await prisma.$disconnect();
  });

  it('logo : droits de l’équipe, variantes, lecture par jeton, remplacement atomique', async () => {
    expect(
      await fail(
        images.uploadOrganization(
          org,
          'logo',
          users.outsider,
          file('a.png', png(900, 600)),
        ),
      ),
    ).toBeInstanceOf(HttpException);
    const first = await images.uploadOrganization(
      org,
      'logo',
      users.owner,
      file('a.png', png(900, 600)),
    );
    expect(first.status).toBe('available');
    expect(first.variants).toEqual([400, 800]);
    const firstKey = (await row(first.id)).storage_key;
    expect(first.src).toBe(`/images/${firstKey}`);
    expect(await onDisk(firstKey, 800)).toBe(true);
    await expect(images.content(firstKey, 400)).resolves.toBeDefined();

    // Un gestionnaire remplace : l'ancienne image n'est plus servie, ses fichiers sont supprimés
    const second = await images.uploadOrganization(
      org,
      'logo',
      users.manager,
      file('b.png', png(300, 300)),
    );
    expect(second.status).toBe('available');
    expect(second.variants).toEqual([400]);
    expect((await row(first.id)).status).toBe('deleted');
    expect((await row(first.id)).active_slot).toBeNull();
    expect(await onDisk(firstKey, 400)).toBe(false);
    expect(await fail(images.content(firstKey, 400))).toBeInstanceOf(
      HttpException,
    );
    const team = await images.organizationImages(org, users.manager);
    expect(team.logo.active?.id).toBe(second.id);
    expect(team.cover.active).toBeNull();
  });

  it('antivirus : détecté refusé, indisponible en attente sans retirer l’image en service', async () => {
    const current = (await images.organizationImages(org, users.owner)).logo
      .active!;
    verdict = () => 'stream: Eicar-Signature FOUND';
    const infected = await images.uploadOrganization(
      org,
      'logo',
      users.owner,
      file('v.png', png(50, 50)),
    );
    expect(infected.status).toBe('infected');
    expect(infected.src).toBeNull();
    expect(await onDisk((await row(infected.id)).storage_key, 400)).toBe(false);

    verdict = () => null; // antivirus indisponible
    const waiting = await images.uploadOrganization(
      org,
      'logo',
      users.owner,
      file('w.png', png(60, 60)),
    );
    expect(waiting.status).toBe('quarantined');
    let team = await images.organizationImages(org, users.owner);
    expect(team.logo.active?.id).toBe(current.id);
    expect(team.logo.pending?.id).toBe(waiting.id);

    // Un nouvel envoi abandonne le précédent encore en attente
    const again = await images.uploadOrganization(
      org,
      'logo',
      users.owner,
      file('x.png', png(70, 70)),
    );
    expect(again.status).toBe('quarantined');
    expect((await row(waiting.id)).status).toBe('deleted');

    verdict = () => 'stream: OK';
    await prisma.image_asset.update({
      where: { id: again.id },
      data: { next_scan_at: new Date(0) },
    });
    expect(await images.rescan(new Date())).toBe(1);
    team = await images.organizationImages(org, users.owner);
    expect(team.logo.active?.id).toBe(again.id);
    expect((await row(current.id)).status).toBe('deleted');
  });

  it('refus : contenu non conforme, taille, association suspendue', async () => {
    expect(
      codeOf(
        await fail(
          images.uploadOrganization(
            org,
            'cover',
            users.owner,
            file('x.jpg', png(10, 10)),
          ),
        ),
      ),
    ).toBe('TYPE_MISMATCH');
    const big = png(10, 10);
    expect(
      codeOf(
        await fail(
          images.uploadOrganization(org, 'logo', users.owner, {
            ...file('big.png', big),
            size: 5 * 1024 * 1024 + 1,
          }),
        ),
      ),
    ).toBe('FILE_TOO_LARGE');
    expect(
      codeOf(
        await fail(
          images.uploadOrganization(
            org,
            'logo',
            users.owner,
            file('t.txt', Buffer.from('bonjour')),
          ),
        ),
      ),
    ).toBeDefined();
    expect(
      await fail(
        images.uploadOrganization(
          suspended,
          'logo',
          users.owner,
          file('a.png', png(40, 40)),
        ),
      ),
    ).toBeInstanceOf(HttpException);
    const byAdmin = await images.uploadOrganization(
      suspended,
      'cover',
      users.admin,
      file('c.png', png(1600, 600)),
    );
    expect(byAdmin.variants).toEqual([400, 800, 1600]);
  });

  it('couverture : envois simultanés → une seule image en service', async () => {
    const results = await Promise.all(
      [1, 2, 3].map((i) =>
        images.uploadOrganization(
          org,
          'cover',
          users.owner,
          file(`c${i}.png`, png(500 + i, 300)),
        ),
      ),
    );
    expect(
      results.every((r) => r.status === 'available' || r.status === 'deleted'),
    ).toBe(true);
    const active = await prisma.image_asset.findMany({
      where: {
        organization_id: org,
        purpose: 'organization_cover',
        active_slot: { not: null },
      },
    });
    expect(active).toHaveLength(1);
    expect(active[0].status).toBe('available');
  });

  /**
   * C2 : un envoi en cours d'analyse appartient à SON pipeline. Le premier envoi est suspendu
   * au déplacement quarantaine → zone publique ; un second envoi (qui le remplace) ou un
   * retrait s'exécute entièrement ; puis le premier reprend.
   */
  const variantsOnDisk = async (key: string, widths: number[]) => {
    const found: string[] = [];
    for (const area of ['media', 'media_quarantine'] as const)
      for (const w of widths)
        if (await storage.exists(area, variantKey(key, w as 400)))
          found.push(`${area}/${w}`);
    return found;
  };

  it('couverture remplacée pendant son analyse : aucun fichier retiré sous le pipeline, une seule image en service', async () => {
    const paused = blockAt(storage, 'move');
    const first = images
      .uploadOrganization(
        org,
        'cover',
        users.owner,
        file('r1.png', png(610, 300)),
      )
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    await paused.reached;
    const second = await images.uploadOrganization(
      org,
      'cover',
      users.owner,
      file('r2.png', png(620, 300)),
    );
    paused.release();
    const result = await first;
    expect('error' in result ? result.error : null).toBeNull();
    const r1 = (result as { value: { id: number } }).value;
    expect((await row(r1.id)).status).toBe('deleted');
    expect(second.status).toBe('available');
    const active = await prisma.image_asset.findMany({
      where: {
        organization_id: org,
        purpose: 'organization_cover',
        active_slot: { not: null },
      },
    });
    expect(active.map((a) => a.id)).toEqual([second.id]);
    // Image en service : toutes ses variantes en zone publique ; remplacée : plus aucun fichier
    const live = await row(second.id);
    const widths = live.variants as number[];
    expect(await variantsOnDisk(live.storage_key, widths)).toEqual(
      widths.map((w) => `media/${w}`),
    );
    const dropped = await row(r1.id);
    expect(
      await variantsOnDisk(dropped.storage_key, dropped.variants as number[]),
    ).toEqual([]);
  });

  it('avatar retiré pendant son analyse : jamais mis en service, fichiers supprimés', async () => {
    const paused = blockAt(storage, 'move');
    const uploading = images
      .uploadAvatar(users.manager, file('a.png', png(300, 300)))
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    await paused.reached;
    await images.removeAvatar(users.manager);
    paused.release();
    const result = await uploading;
    expect('error' in result ? result.error : null).toBeNull();
    const r = await row((result as { value: { id: number } }).value.id);
    expect(r.status).toBe('deleted');
    expect(r.active_slot).toBeNull();
    expect(await variantsOnDisk(r.storage_key, r.variants as number[])).toEqual(
      [],
    );
  });

  it('suppression et anciennes URL : retrait explicite par l’équipe seulement', async () => {
    await prisma.media_association.create({
      data: {
        title: 'Ancienne',
        url: 'https://exemple.invalid/a.png',
        organization_id: org,
      },
    });
    expect(
      await fail(images.removeLegacyOrganization(org, users.outsider)),
    ).toBeInstanceOf(HttpException);
    expect(
      (await images.organizationImages(org, users.owner)).legacyCount,
    ).toBe(1);
    expect(
      (await images.removeLegacyOrganization(org, users.owner)).deleted,
    ).toBe(1);
    const logo = (await images.organizationImages(org, users.owner)).logo
      .active!;
    const key = (await row(logo.id)).storage_key;
    expect(
      await fail(images.removeOrganization(org, 'logo', users.outsider)),
    ).toBeInstanceOf(HttpException);
    await images.removeOrganization(org, 'logo', users.owner);
    expect(
      (await images.organizationImages(org, users.owner)).logo.active,
    ).toBeNull();
    expect(await onDisk(key, 400)).toBe(false);
  });

  it('avatar : photo du profil, retrait vers l’avatar par défaut, ancienne URL conservée', async () => {
    const me = users.outsider;
    const up = await images.uploadAvatar(me, file('me.png', png(1000, 1000)));
    expect(up.variants).toEqual([400, 800]);
    const key = (await row(up.id)).storage_key;
    const profil = () =>
      prisma.profil.findUniqueOrThrow({ where: { user_id: me.userId } });
    expect((await profil()).profil_picture).toBe(`/images/${key}/w/400`);
    expect((await images.myAvatar(me)).active?.id).toBe(up.id);
    await images.removeAvatar(me);
    expect((await profil()).profil_picture).toBeNull();

    // Ancienne photo par URL : jamais effacée par le retrait d'un avatar téléversé
    await prisma.profil.update({
      where: { user_id: me.userId },
      data: { profil_picture: 'https://exemple.invalid/p.jpg' },
    });
    await images.removeAvatar(me);
    expect((await profil()).profil_picture).toBe(
      'https://exemple.invalid/p.jpg',
    );
  });

  it('anonymisation et orphelins : fichiers repris par le balayage commun', async () => {
    const me = users.manager;
    const up = await images.uploadAvatar(me, file('m.png', png(500, 500)));
    const key = (await row(up.id)).storage_key;
    await prisma.$transaction((tx) =>
      ImageAssetService.anonymize(tx, me.userId),
    );
    expect((await row(up.id)).status).toBe('deleted');
    expect(await fail(images.content(key, 400))).toBeInstanceOf(HttpException);
    // Fichier encore présent : supprimé seulement après le délai de grâce
    expect(await onDisk(key, 400)).toBe(true);
    const old = new Date(Date.now() - 2 * 3_600_000);
    const live = (await images.organizationImages(org, users.owner)).cover
      .active!;
    const liveKey = (await row(live.id)).storage_key;
    for (const name of [
      variantKey(key, 400),
      variantKey(key, 800),
      variantKey(liveKey, 400),
    ])
      if (await storage.exists('media', name))
        utimesSync(storage.path('media', name), old, old);
    expect(await pipeline.sweepOrphans()).toBeGreaterThanOrEqual(1);
    expect(await onDisk(key, 400)).toBe(false);
    expect(await onDisk(liveKey, 400)).toBe(true);
  });
});
