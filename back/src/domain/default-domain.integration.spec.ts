/**
 * Domaine par défaut « Autre » : garanti par la migration 20261116170000_default_domain.
 * Ce spec ne crée jamais le domaine lui-même : sur une base neuve (CI), il échoue si la
 * migration ne l'a pas inséré. Vrais ClubService / DomainService / Prisma ; adresse et
 * e-mails simulés.
 */
import { Test } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { user_role } from 'prisma/generated/prisma/enums';
import { ClubService } from 'src/club/club.service';
import { ClubNotificationService } from 'src/club/club-notification.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { AddressService } from 'src/address/address.service';
import { UserService } from 'src/user/user.service';
import { MailService } from 'src/mail/mail.service';
import { DomainService } from './domain.service';
import { DEFAULT_DOMAIN_NAME } from './domain.constants';

const SUFFIX = `${Date.now()}`;

describe('Domaine par défaut des associations (intégration)', () => {
  let prisma: PrismaService;
  let clubs: ClubService;
  let domains: DomainService;
  let ownerId: number;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ClubService,
        DomainService,
        ResourceAccessService,
        ClubNotificationService,
        {
          provide: AddressService,
          useFactory: (p: PrismaService) => ({
            create: (data: {
              city: string;
              postal_code: string;
              country: string;
            }) =>
              p.address.create({
                data: {
                  city: data.city,
                  postal_code: data.postal_code,
                  country: data.country,
                },
              }),
          }),
          inject: [PrismaService],
        },
        { provide: UserService, useValue: {} },
        {
          provide: MailService,
          useValue: {
            send: jest.fn().mockResolvedValue(true),
            appLink: jest.fn(),
          },
        },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    clubs = moduleRef.get(ClubService);
    domains = moduleRef.get(DomainService);
    const owner = await prisma.user.create({
      data: {
        mail: `defaut.domaine.${SUFFIX}@test.fr`,
        password: 'x',
        role: user_role.volunteer,
        email_verified_at: new Date(),
      },
    });
    ownerId = owner.id;
  });

  afterAll(async () => {
    try {
      const orgs = await prisma.organization.findMany({
        where: { user_id: ownerId },
        select: { id: true, address_id: true },
      });
      const ids = orgs.map((o) => o.id);
      await prisma.domain_organization.deleteMany({
        where: { organization_id: { in: ids } },
      });
      await prisma.media_association.deleteMany({
        where: { organization_id: { in: ids } },
      });
      await prisma.organization.deleteMany({ where: { id: { in: ids } } });
      await prisma.address.deleteMany({
        where: { id: { in: orgs.map((o) => o.address_id) } },
      });
      await prisma.user.deleteMany({ where: { id: ownerId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('existe une seule fois, sans intervention (migration)', async () => {
    await expect(
      prisma.domain.count({ where: { name: DEFAULT_DOMAIN_NAME } }),
    ).resolves.toBe(1);
  });

  it('une association créée puis modifiée sans domaine reçoit « Autre »', async () => {
    const created = await clubs.create(
      {
        name: `Asso sans domaine ${SUFFIX}`,
        description: 'Création sans domaine explicite',
        address: {
          street: '1 rue de test',
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
        },
        media: [],
      },
      ownerId,
      true,
    );
    const linksOf = (id: number) =>
      prisma.domain_organization.findMany({
        where: { organization_id: id },
        select: { domain_name: true },
      });
    await expect(linksOf(created.id)).resolves.toEqual([
      { domain_name: DEFAULT_DOMAIN_NAME },
    ]);

    const updated = await clubs.update(
      created.id,
      { name: `Asso renommée ${SUFFIX}` } as never,
      { userId: ownerId, role: user_role.volunteer },
    );
    expect(updated.name).toBe(`Asso renommée ${SUFFIX}`);
    await expect(linksOf(created.id)).resolves.toEqual([
      { domain_name: DEFAULT_DOMAIN_NAME },
    ]);
  });

  it('ne peut être ni supprimé ni renommé', async () => {
    await expect(domains.remove(DEFAULT_DOMAIN_NAME)).rejects.toThrow(
      ConflictException,
    );
    await expect(
      domains.update(DEFAULT_DOMAIN_NAME, { name: 'Divers' }),
    ).rejects.toThrow(ConflictException);
    await expect(
      prisma.domain.count({ where: { name: DEFAULT_DOMAIN_NAME } }),
    ).resolves.toBe(1);
  });
});
