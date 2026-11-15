import { Test, TestingModule } from '@nestjs/testing';
import { ClubService } from './club.service';
import { ClubNotificationService } from './club-notification.service';
import { MailService } from 'src/mail/mail.service';
import { UserService } from '../user/user.service'; // ← import de la CLASSE
import { PrismaService } from 'prisma/prisma.service';
import { AddressService } from '../address/address.service';
import { DomainService } from '../domain/domain.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/client';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';

// ============================================================
// MOCKS
// On simule UserService et GeocodingService
// car ils ont des dépendances trop complexes (JWT, API externe)
// ============================================================

const mockUserService = {
  findOne: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
};

const mockGeocodingService = {
  // Simule le retour de l'API Nominatim sans appel réseau réel
  geocodeAddress: jest.fn().mockResolvedValue({
    latitude: 48.8566,
    longitude: 2.3522,
  }),
};

// ============================================================
// TESTS
// ============================================================

describe('ClubService (intégration)', () => {
  let clubService: ClubService;
  let prisma: PrismaService;

  // Ces ids seront remplis pendant les tests
  // et utilisés dans afterAll pour nettoyer la base
  let testUserId: number;
  let testClubId: number;
  let testAddressId: number;

  // ──────────────────────────────────────────────────────────
  // beforeAll : créé le module de test UNE FOIS
  // ──────────────────────────────────────────────────────────
  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClubService,
        PrismaService, // VRAI Prisma → vraie base de données de test
        AddressService, // VRAI AddressService
        DomainService, // VRAI DomainService
        ResourceAccessService, // VRAI contrôle des droits

        // On utilise la CLASSE comme token (et non une string)
        // C'est comme ça que NestJS identifie ses providers
        {
          provide: UserService, // ← la classe, pas 'UserService'
          useValue: mockUserService, // ← le faux objet
        },
        // E-mails simulés : aucun envoi (jalon 2b)
        ClubNotificationService,
        {
          provide: MailService,
          useValue: { send: jest.fn(), appLink: jest.fn() },
        },
        {
          provide: GeocodingService,
          useValue: mockGeocodingService,
        },
      ],
    }).compile();

    clubService = module.get<ClubService>(ClubService);
    prisma = module.get<PrismaService>(PrismaService);

    // Crée un utilisateur de test directement via Prisma
    // (on évite UserService car il dépend de AuthService)
    const testUser = await prisma.user.create({
      data: {
        mail: 'test.integration.club@test.fr',
        password: 'hashedpassword123',
        role: user_role.organisator,
        // Adresse vérifiée : requise pour créer une association (jalon 2b)
        email_verified_at: new Date(),
      },
    });
    testUserId = testUser.id;

    // S'assure que les domaines existent en base de test
    // upsert = crée si n'existe pas, ne fait rien si existe déjà
    await prisma.domain.upsert({
      where: { name: 'Sport' },
      update: {},
      create: { name: 'Sport' },
    });

    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
  });

  // ──────────────────────────────────────────────────────────
  // afterAll : nettoie TOUT ce qui a été créé en base de test
  // Important : on supprime dans l'ordre enfants → parents
  // car MySQL refuse de supprimer un parent qui a des enfants
  // ──────────────────────────────────────────────────────────
  afterAll(async () => {
    if (testClubId) {
      await prisma.media_association.deleteMany({
        where: { organization_id: testClubId },
      });
      await prisma.domain_organization.deleteMany({
        where: { organization_id: testClubId },
      });
      await prisma.organization.delete({
        where: { id: testClubId },
      });
    }

    if (testAddressId) {
      await prisma.address.delete({
        where: { id: testAddressId },
      });
    }

    if (testUserId) {
      await prisma.user.delete({
        where: { id: testUserId },
      });
    }

    await prisma.$disconnect();
  });

  // ============================================================
  // TEST 1 — Créer un club
  // Vérifie que toutes les relations sont bien créées en base
  // ============================================================
  describe('create()', () => {
    it('devrait créer un club avec son adresse, ses domaines et son image', async () => {
      const result = await clubService.create(
        {
          name: 'Club Intégration Test',
          description: 'Description du club pour le test intégration',
          domains: ['Sport'],
          address: {
            street: 'Rue du Test',
            city: 'Paris',
            postal_code: '75001',
            country: 'France',
          },
          media: [], // vide → image par défaut appliquée par le service
        },
        testUserId,
      );

      // On sauvegarde les ids pour le nettoyage dans afterAll
      testClubId = result.id;
      testAddressId = result.address.id;

      // Le club a bien été créé
      expect(result.name).toBe('Club Intégration Test');
      expect(result.status).toBe('active');
      expect(result.verification).toBe('unverified');

      // L'adresse a bien été créée et liée au club
      expect(result.address).toBeDefined();
      expect(result.address.city).toBe('Paris');

      // Le domaine 'Sport' a bien été lié
      expect(result.domain_organization).toHaveLength(1);
      expect(result.domain_organization[0].domain_name).toBe('Sport');

      // L'image par défaut a bien été créée (media était vide)
      expect(result.media_association).toHaveLength(1);

      // L'utilisateur est bien lié au club
      expect(result.user.id).toBe(testUserId);
    });
  });

  // ============================================================
  // TEST 2 — Trouver un club par son id
  // ============================================================
  describe('findOne()', () => {
    it('devrait retourner le club avec ses domaines et médias', async () => {
      const result = await clubService.findOne(testClubId);

      expect(result.id).toBe(testClubId);
      expect(result.name).toBe('Club Intégration Test');
      expect(result.domains).toContain('Sport');
      expect(result.address.city).toBe('Paris');
    });

    it("devrait lever une NotFoundException si le club n'existe pas", async () => {
      // 999999 est un id qui n'existe pas en base
      await expect(clubService.findOne(999999)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================================
  // TEST 3 — Vérifier les droits sur un club
  // ============================================================
  describe('findOneByOwner()', () => {
    it('devrait autoriser le propriétaire du club', async () => {
      const result = await clubService.findOneByOwner(
        testClubId,
        testUserId, // c'est bien le propriétaire
        user_role.organisator,
      );
      expect(result).toBeDefined();
    });

    it("devrait lever une ForbiddenException si ce n'est pas le propriétaire", async () => {
      await expect(
        clubService.findOneByOwner(
          testClubId,
          999999, // pas le propriétaire
          user_role.volunteer, // pas admin non plus
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('devrait autoriser un admin même sans être propriétaire', async () => {
      const result = await clubService.findOneByOwner(
        testClubId,
        999999, // pas le propriétaire
        user_role.admin, // mais admin → autorisé quand même
      );
      expect(result).toBeDefined();
    });
  });

  // ============================================================
  // TEST 4 — Archiver un club (soft delete)
  // remove() archive (status = archived) au lieu de supprimer
  // ============================================================
  describe('remove()', () => {
    it('devrait archiver le club (status = archived) sans le supprimer', async () => {
      await clubService.remove(testClubId, {
        userId: testUserId,
        role: user_role.organisator,
      });

      // On vérifie directement en base que le club existe encore
      const clubEnBase = await prisma.organization.findUnique({
        where: { id: testClubId },
      });

      // ── Correction du rouge TypeScript ────────────────────
      // clubEnBase peut être null si le club n'existe pas
      // On vérifie d'abord qu'il existe, puis on accède à status
      expect(clubEnBase).not.toBeNull(); // le club existe toujours ✅

      if (clubEnBase) {
        expect(clubEnBase.status).toBe('archived'); // mais il est archivé ✅
        expect(clubEnBase.archived_at).not.toBeNull();
      }
    });
  });
});
