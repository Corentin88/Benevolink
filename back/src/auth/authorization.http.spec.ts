/**
 * Tests HTTP des corrections P0-3 : vrais AuthGuard/RolesGuard/ValidationPipe, services métier simulés.
 * Vérifie les refus au niveau route (non authentifié, mauvais rôle, DTO invalide) et la
 * propagation de l'utilisateur authentifié vers les services qui contrôlent la propriété.
 */
import {
  INestApplication,
  ValidationPipe,
  ForbiddenException,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { AuthGuard } from './guards/auth.guard';
import { SessionService } from './session.service';
import { RolesGuard } from './guards/roles.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UserService } from 'src/user/user.service';
import { AccountSecurityService } from './account-security/account-security.service';
import { UserController } from 'src/user/user.controller';
import { EventController } from 'src/event/event.controller';
import { EventService } from 'src/event/event.service';
import { AddressController } from 'src/address/address.controller';
import { AddressService } from 'src/address/address.service';
import {
  ReviewAdminController,
  ReviewController,
} from 'src/review/review.controller';
import { ReviewService } from 'src/review/review.service';
import { ReviewQueryService } from 'src/review/review-query.service';
import { ReviewModerationService } from 'src/review/review-moderation.service';
import { ClubController } from 'src/club/club.controller';
import { BadgeController } from 'src/badge/badge.controller';
import { BadgeService } from 'src/badge/badge.service';
import { ReputationQueryService } from 'src/badge/reputation-query.service';
import { KarmaController } from 'src/karma/karma.controller';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeAdminController } from 'src/badge/badge-admin.controller';
import { BadgeAdminService } from 'src/badge/badge-admin.service';
import { SkillCategoryController } from 'src/skill_category/skill_category.controller';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { TaskPresetController } from 'src/task_preset/task_preset.controller';
import { TaskPresetService } from 'src/task_preset/task_preset.service';
import { ClubService } from 'src/club/club.service';
import { ClubMembershipService } from 'src/club/club-membership.service';

const SECRET = 'test-secret-p0-3';

describe('Autorisations HTTP (P0-3)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const userService = {
    countByEmail: jest.fn().mockResolvedValue(0),
    create: jest.fn().mockResolvedValue({ id: 1 }),
    findAll: jest.fn().mockResolvedValue([]),
  };
  const clubService = {
    findAll: jest.fn().mockResolvedValue([]),
  };
  const eventService = {
    create: jest.fn().mockResolvedValue({ id: 1 }),
    update: jest.fn().mockResolvedValue({ id: 1 }),
  };
  const addressService = {
    findOne: jest.fn().mockResolvedValue({ id: 1 }),
    findAll: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    create: jest.fn(),
  };
  const reviewService = {
    submitVolunteerReview: jest.fn().mockResolvedValue({}),
    organizationReviews: jest.fn().mockResolvedValue({}),
  };
  const moderationService = {
    report: jest.fn().mockResolvedValue({}),
    moderate: jest.fn().mockResolvedValue({}),
    listReports: jest.fn().mockResolvedValue({}),
    organizationModeration: jest.fn().mockResolvedValue({}),
    openReportCounts: jest.fn().mockResolvedValue({ open: 0 }),
  };
  const badgeService = {
    organizationReputation: jest.fn().mockResolvedValue({}),
    organizationBadges: jest.fn().mockResolvedValue({}),
  };
  const badgeAdminService = {
    settings: jest.fn().mockReturnValue({}),
    list: jest.fn().mockResolvedValue({}),
    create: jest.fn().mockResolvedValue({}),
    update: jest.fn().mockResolvedValue({}),
    archive: jest.fn().mockResolvedValue({}),
  };
  const categoryService = {
    findAll: jest.fn().mockResolvedValue([]),
    adminList: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({}),
  };
  const presetService = {
    adminList: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({}),
  };
  const karmaService = {
    organizationKarma: jest.fn().mockResolvedValue({}),
    organizationHistory: jest.fn().mockResolvedValue({}),
  };

  const tokenFor = (userId: number, role: user_role) =>
    jwt.sign({ userId, role });
  const auth = (userId: number, role: user_role) => ({
    Authorization: `Bearer ${tokenFor(userId, role)}`,
  });

  const validSignup = (role: string) => ({
    mail: 'new@example.org',
    password: 'motdepasse-solide',
    role,
    profil: { first_name: 'A', last_name: 'B' },
  });

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [
        AuthController,
        UserController,
        EventController,
        AddressController,
        ReviewController,
        ReviewAdminController,
        ClubController,
        BadgeController,
        KarmaController,
        BadgeAdminController,
        SkillCategoryController,
        TaskPresetController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        // Sessions toujours actives ici : la révocation est testée dans session-revocation.http.spec.ts
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: AuthService, useValue: {} },
        { provide: UserService, useValue: userService },
        { provide: AccountSecurityService, useValue: {} },
        { provide: EventService, useValue: eventService },
        { provide: AddressService, useValue: addressService },
        { provide: ReviewService, useValue: reviewService },
        { provide: ReviewQueryService, useValue: reviewService },
        { provide: ReviewModerationService, useValue: moderationService },
        { provide: ClubService, useValue: clubService },
        { provide: ClubMembershipService, useValue: clubService },
        { provide: BadgeService, useValue: badgeService },
        { provide: ReputationQueryService, useValue: badgeService },
        { provide: KarmaService, useValue: karmaService },
        { provide: BadgeAdminService, useValue: badgeAdminService },
        { provide: SkillCategoryService, useValue: categoryService },
        { provide: TaskPresetService, useValue: presetService },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  describe('S2 — POST /auth/signup', () => {
    it('inscription publique autorisée en bénévole', async () => {
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send(validSignup('volunteer'))
        .expect(201);
      expect(userService.create).toHaveBeenCalled();
    });

    it('rôle facultatif : inscription sans rôle acceptée (bénévole par défaut)', async () => {
      const { role: _role, ...body } = validSignup('volunteer');
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send(body)
        .expect(201);
      expect(userService.create).toHaveBeenCalled();
    });

    it('ancien rôle organisateur refusé (400, rôle supprimé au jalon 2c)', async () => {
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send(validSignup('organisator'))
        .expect(400);
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('refuse le rôle admin à un visiteur anonyme', async () => {
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send(validSignup('admin'))
        .expect(403);
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('refuse le rôle admin demandé avec un jeton bénévole', async () => {
      for (const role of [user_role.volunteer]) {
        await request(app.getHttpServer())
          .post('/auth/signup')
          .set(auth(5, role))
          .send(validSignup('admin'))
          .expect(403);
      }
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('refuse le rôle admin avec un jeton invalide (traité comme anonyme)', async () => {
      await request(app.getHttpServer())
        .post('/auth/signup')
        .set({ Authorization: 'Bearer faux.jeton.admin' })
        .send(validSignup('admin'))
        .expect(403);
    });

    it('refuse le rôle admin même avec un jeton admin valide (opération isolée dans POST /user)', async () => {
      await request(app.getHttpServer())
        .post('/auth/signup')
        .set(auth(1, user_role.admin))
        .send(validSignup('admin'))
        .expect(403);
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('refuse un jeton signé avec un autre secret', async () => {
      const forged = new JwtService({ secret: 'autre-secret' }).sign({
        userId: 1,
        role: 'admin',
      });
      await request(app.getHttpServer())
        .post('/auth/signup')
        .set({ Authorization: `Bearer ${forged}` })
        .send(validSignup('admin'))
        .expect(403);
    });
  });

  describe('S2 — POST /user (création de compte back-office)', () => {
    it('refusé sans authentification', async () => {
      await request(app.getHttpServer())
        .post('/user')
        .send(validSignup('admin'))
        .expect(401);
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('refusé à un bénévole (même propriétaire d’association)', async () => {
      for (const role of [user_role.volunteer]) {
        await request(app.getHttpServer())
          .post('/user')
          .set(auth(5, role))
          .send(validSignup('admin'))
          .expect(403);
      }
      expect(userService.create).not.toHaveBeenCalled();
    });

    it('refusé avec un jeton forgé (secret différent) se déclarant admin', async () => {
      const forged = new JwtService({ secret: 'autre-secret' }).sign({
        userId: 1,
        role: 'admin',
      });
      await request(app.getHttpServer())
        .post('/user')
        .set({ Authorization: `Bearer ${forged}` })
        .send(validSignup('admin'))
        .expect(401);
      expect(userService.create).not.toHaveBeenCalled();
    });

    it.each(['admin', 'volunteer'])(
      'un admin authentifié crée un compte %s',
      async (role) => {
        await request(app.getHttpServer())
          .post('/user')
          .set(auth(1, user_role.admin))
          .send(validSignup(role))
          .expect(201);
        expect(userService.create).toHaveBeenCalledWith(
          expect.objectContaining({ role }),
        );
      },
    );

    it("renvoie 409 si l'email existe déjà (attendu par le back-office)", async () => {
      userService.countByEmail.mockResolvedValueOnce(1);
      await request(app.getHttpServer())
        .post('/user')
        .set(auth(1, user_role.admin))
        .send(validSignup('admin'))
        .expect(409);
    });

    it('rejette un rôle inconnu', async () => {
      await request(app.getHttpServer())
        .post('/user')
        .set(auth(1, user_role.admin))
        .send(validSignup('superadmin'))
        .expect(400);
    });
  });

  describe('S3/S4 — événements', () => {
    // Corps conforme à UpdateEventDto, tel que l'envoie le front (EventFormPage.tsx)
    const validUpdate = {
      name: 'Tournoi',
      address: {
        city: 'Paris',
        postal_code: '75001',
        country: 'France',
      },
    };
    const validCreate = {
      organization_id: 10,
      address: { city: 'Paris', postal_code: '75001', country: 'France' },
    };

    it('PATCH /event/:id refusé sans authentification', async () => {
      await request(app.getHttpServer())
        .patch('/event/5')
        .send(validUpdate)
        .expect(401);
      expect(eventService.update).not.toHaveBeenCalled();
    });

    it('PATCH /event/:id : aucun rôle organisateur, le droit est vérifié par appartenance dans le service', async () => {
      eventService.update.mockRejectedValueOnce(new ForbiddenException());
      await request(app.getHttpServer())
        .patch('/event/5')
        .set(auth(2, user_role.volunteer))
        .send(validUpdate)
        .expect(403);
      expect(eventService.update).toHaveBeenCalledWith(
        5,
        expect.anything(),
        expect.objectContaining({ userId: 2, role: 'volunteer' }),
      );
    });

    it('POST /event refusé sans authentification', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .send(validCreate)
        .expect(401);
      expect(eventService.create).not.toHaveBeenCalled();
    });

    it("POST /event : un compte non membre de l'association est refusé par le service (403)", async () => {
      eventService.create.mockRejectedValueOnce(new ForbiddenException());
      await request(app.getHttpServer())
        .post('/event')
        .set(auth(3, user_role.volunteer))
        .send(validCreate)
        .expect(403);
      expect(eventService.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ userId: 3 }),
      );
    });

    it("POST /event transmet l'utilisateur authentifié au service", async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(auth(1, user_role.volunteer))
        .send(validCreate)
        .expect(201);
      expect(eventService.create).toHaveBeenCalledWith(
        expect.objectContaining({ organization_id: 10 }),
        expect.objectContaining({ userId: 1 }),
      );
    });
  });

  describe('S5 — /address', () => {
    it.each([
      ['get', '/address/1'],
      ['patch', '/address/1'],
      ['delete', '/address/1'],
      ['post', '/address/create'],
    ] as const)(
      '%s %s refusé à un compte non admin (bénévole ou membre d’association)',
      async (method, url) => {
        for (const role of [user_role.volunteer]) {
          await request(app.getHttpServer())
            [method](url)
            .set(auth(2, role))
            .send({})
            .expect(403);
        }
      },
    );

    it('GET /address/:id refusé sans authentification', async () => {
      await request(app.getHttpServer()).get('/address/1').expect(401);
    });

    it('GET /address/:id autorisé pour un admin', async () => {
      await request(app.getHttpServer())
        .get('/address/1')
        .set(auth(1, user_role.admin))
        .expect(200);
      expect(addressService.findOne).toHaveBeenCalledWith(1);
    });
  });

  describe('S6 — évaluations (lot 6c)', () => {
    const valid = { punctuality: 5, communication: 4, commitment: 3 };
    const url = '/event/5/reviews/volunteers/30';

    it('refusé sans authentification', async () => {
      await request(app.getHttpServer()).post(url).send(valid).expect(401);
      expect(reviewService.submitVolunteerReview).not.toHaveBeenCalled();
    });

    it.each([
      ['note 0', { ...valid, punctuality: 0 }],
      ['note 6', { ...valid, communication: 6 }],
      ['note décimale', { ...valid, commitment: 3.5 }],
      ['note texte', { ...valid, commitment: '4' }],
      ['critère manquant', { punctuality: 5, communication: 4 }],
      ['commentaire trop long', { ...valid, comment: 'x'.repeat(1001) }],
      ['champ inconnu', { ...valid, recommendation: true }],
    ])('rejette un DTO invalide (%s)', async (_label, body) => {
      await request(app.getHttpServer())
        .post(url)
        .set(auth(1, user_role.volunteer))
        .send(body)
        .expect(400);
      expect(reviewService.submitVolunteerReview).not.toHaveBeenCalled();
    });

    it('commentaire de 1 000 caractères accepté, paramètres transmis', async () => {
      const body = { ...valid, comment: 'x'.repeat(1000) };
      await request(app.getHttpServer())
        .post(url)
        .set(auth(1, user_role.volunteer))
        .send(body)
        .expect(201);
      expect(reviewService.submitVolunteerReview).toHaveBeenCalledWith(
        5,
        30,
        body,
        expect.objectContaining({ userId: 1 }),
      );
    });

    it('signalement sans motif valide refusé', async () => {
      await request(app.getHttpServer())
        .post('/reviews/9/reports')
        .set(auth(1, user_role.volunteer))
        .send({ reason: 'pas-un-motif' })
        .expect(400);
    });

    it('modération réservée aux admins', async () => {
      await request(app.getHttpServer())
        .post('/admin/reviews/9/moderation')
        .set(auth(1, user_role.volunteer))
        .send({ action: 'hide', reason: 'Abus' })
        .expect(403);
      await request(app.getHttpServer())
        .get('/admin/review-reports')
        .set(auth(1, user_role.volunteer))
        .expect(403);
      expect(moderationService.moderate).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .post('/admin/reviews/9/moderation')
        .set(auth(2, user_role.admin))
        .send({ action: 'hide', reason: 'Abus' })
        .expect(201);
    });

    it('modération sans motif refusée', async () => {
      await request(app.getHttpServer())
        .post('/admin/reviews/9/moderation')
        .set(auth(2, user_role.admin))
        .send({ action: 'hide', reason: '   ' })
        .expect(400);
    });

    it('avis publics d’une association consultables sans compte', async () => {
      await request(app.getHttpServer()).get('/club/7/reviews').expect(200);
      expect(reviewService.organizationReviews).toHaveBeenCalledWith(
        7,
        undefined,
        {},
      );
    });

    it('réputation d’une association (lot 6d.2) : seule la synthèse est publique', async () => {
      await request(app.getHttpServer()).get('/club/7/reputation').expect(200);
      expect(badgeService.organizationReputation).toHaveBeenCalledWith(
        7,
        undefined,
      );
      // Données de gestion : jamais sans compte (l'équipe est vérifiée par le service)
      for (const url of [
        '/club/7/reviews/moderation',
        '/club/7/karma/history',
        '/club/7/badges',
        '/club/7/karma',
        // Lot 6d.3 : profil d'un bénévole, contexte d'événement seulement
        '/event/5/volunteers/30/profile',
      ])
        await request(app.getHttpServer()).get(url).expect(401);
      expect(moderationService.organizationModeration).not.toHaveBeenCalled();
      expect(karmaService.organizationHistory).not.toHaveBeenCalled();
      await request(app.getHttpServer())
        .get('/club/7/reviews/moderation')
        .set(auth(1, user_role.volunteer))
        .expect(200);
      expect(moderationService.organizationModeration).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ userId: 1 }),
        {},
      );
      // Pagination (lot 6e) : paramètres validés
      await request(app.getHttpServer())
        .get('/club/7/reviews/moderation?kind=reports&cursor=12&limit=5')
        .set(auth(1, user_role.volunteer))
        .expect(200);
      expect(moderationService.organizationModeration).toHaveBeenLastCalledWith(
        7,
        expect.objectContaining({ userId: 1 }),
        { kind: 'reports', cursor: 12, limit: 5 },
      );
      await request(app.getHttpServer())
        .get('/club/7/reviews/moderation?kind=all')
        .set(auth(1, user_role.volunteer))
        .expect(400);
    });

    it('ancienne route POST /feedback/:eventId retirée', async () => {
      await request(app.getHttpServer())
        .post('/feedback/5')
        .set(auth(1, user_role.volunteer))
        .send([])
        .expect(404);
    });
  });

  describe('Administration de la réputation (lot 6d.4)', () => {
    const routes: [string, string, object][] = [
      ['get', '/admin/review-reports/summary', {}],
      ['get', '/admin/review-reports', {}],
      ['get', '/admin/reputation/settings', {}],
      ['get', '/admin/badges', {}],
      ['post', '/admin/badges/3/archive', { version: 1 }],
      ['get', '/admin/skill_categories', {}],
      [
        'patch',
        '/admin/update-skill_category/Service',
        { version: 1, label: 'Service' },
      ],
      ['get', '/task-preset/admin/task-presets', {}],
      [
        'patch',
        '/task-preset/admin/update-TaskPreset/2',
        { version: 1, name: 'Modèle' },
      ],
    ];
    const call = (method: string, url: string) =>
      (
        request(app.getHttpServer()) as unknown as Record<
          string,
          (u: string) => request.Test
        >
      )[method](url);

    it.each(routes)(
      '%s %s : 401 sans compte, 403 bénévole/organisateur, admin autorisé',
      async (method, url, body) => {
        await call(method, url).send(body).expect(401);
        await call(method, url)
          .set(auth(1, user_role.volunteer))
          .send(body)
          .expect(403);
        const res = await call(method, url)
          .set(auth(2, user_role.admin))
          .send(body);
        expect([200, 201]).toContain(res.status);
      },
    );

    it('DTO invalides refusés (400) avant le service', async () => {
      const admin = auth(2, user_role.admin);
      const valid = {
        family: 'volunteer_general',
        criterion: 'events',
        threshold: 2,
        name: 'N',
        description: 'D',
        icon: 'sprout',
      };
      for (const body of [
        { ...valid, family: 'xp' },
        { ...valid, criterion: 'duration' },
        { ...valid, threshold: 0 },
        { ...valid, name: '<b>N</b>' },
        { ...valid, expression: '1+1' },
      ])
        await request(app.getHttpServer())
          .post('/admin/badges')
          .set(admin)
          .send(body)
          .expect(400);
      expect(badgeAdminService.create).not.toHaveBeenCalled();
      // Version obligatoire (verrou optimiste)
      await request(app.getHttpServer())
        .patch('/admin/update-skill_category/Service')
        .set(admin)
        .send({ label: 'X' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/admin/badges/3/archive')
        .set(admin)
        .send({})
        .expect(400);
      await request(app.getHttpServer())
        .post('/admin/review-reports/4/decision')
        .set(admin)
        .send({ decision: 'uphold', note: '  ' })
        .expect(400);
      await request(app.getHttpServer())
        .get('/admin/review-reports?target=xp')
        .set(admin)
        .expect(400);
    });

    it('catalogue des catégories lisible sans compte (libellés affichés)', async () => {
      await request(app.getHttpServer()).get('/skill_category').expect(200);
    });
  });

  // Listes d'administration (tableau de bord admin) : elles exposent des e-mails,
  // elles doivent rester strictement réservées au rôle admin.
  describe('Administration — listes réservées aux admins', () => {
    const routes = [
      { path: '/club', service: () => clubService.findAll },
      { path: '/user', service: () => userService.findAll },
    ];

    it.each(routes)(
      'GET $path refusé sans authentification',
      async ({ path, service }) => {
        await request(app.getHttpServer()).get(path).expect(401);
        expect(service()).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      'GET $path refusé à un compte non admin',
      async ({ path, service }) => {
        await request(app.getHttpServer())
          .get(path)
          .set(auth(2, user_role.volunteer))
          .expect(403);
        await request(app.getHttpServer())
          .get(path)
          .set(auth(3, user_role.volunteer))
          .expect(403);
        expect(service()).not.toHaveBeenCalled();
      },
    );

    it.each(routes)(
      'GET $path autorisé pour un admin',
      async ({ path, service }) => {
        await request(app.getHttpServer())
          .get(path)
          .set(auth(1, user_role.admin))
          .expect(200);
        expect(service()).toHaveBeenCalledTimes(1);
      },
    );
  });
});
