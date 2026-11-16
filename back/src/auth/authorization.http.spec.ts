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
import { FeedbackOrganizationController } from 'src/feedback_organization/feedback_organization.controller';
import { FeedbackOrganizationService } from 'src/feedback_organization/feedback_organization.service';
import { ClubController } from 'src/club/club.controller';
import { ClubService } from 'src/club/club.service';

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
  const feedbackService = {
    createMany: jest.fn().mockResolvedValue([]),
    getFeedbackPageData: jest.fn().mockResolvedValue({}),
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
        FeedbackOrganizationController,
        ClubController,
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
        { provide: FeedbackOrganizationService, useValue: feedbackService },
        { provide: ClubService, useValue: clubService },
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
    // Corps conforme à UpdateEventDto, tel que l'envoie le front (CreateEvenement.tsx)
    const validUpdate = {
      id: 5,
      address_id: 7,
      status: 'pending',
      isPublish: false,
      address: {
        id: 7,
        city: 'Paris',
        postal_code: '75001',
        country: 'France',
      },
      Tasks: [],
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
        .send({ isPublish: false })
        .expect(401);
      expect(eventService.create).not.toHaveBeenCalled();
    });

    it("POST /event : un compte non membre de l'association est refusé par le service (403)", async () => {
      eventService.create.mockRejectedValueOnce(new ForbiddenException());
      await request(app.getHttpServer())
        .post('/event')
        .set(auth(3, user_role.volunteer))
        .send({ isPublish: false, organization_id: 10 })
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
        .send({ isPublish: false, organization_id: 10 })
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

  describe('S6 — POST /feedback/:eventId', () => {
    const valid = [{ recommendation: true, user_id: 30, task_id: 100 }];

    it('refusé sans authentification', async () => {
      await request(app.getHttpServer())
        .post('/feedback/5')
        .send(valid)
        .expect(401);
      expect(feedbackService.createMany).not.toHaveBeenCalled();
    });

    it("compte non gestionnaire de l'événement : refusé par le service (403)", async () => {
      feedbackService.createMany.mockRejectedValueOnce(
        new ForbiddenException(),
      );
      await request(app.getHttpServer())
        .post('/feedback/5')
        .set(auth(3, user_role.volunteer))
        .send(valid)
        .expect(403);
      expect(feedbackService.createMany).toHaveBeenCalledWith(
        5,
        expect.anything(),
        expect.objectContaining({ userId: 3 }),
      );
    });

    it.each([
      ['user_id manquant', [{ recommendation: true, task_id: 100 }]],
      [
        'recommendation non booléen',
        [{ recommendation: 'oui', user_id: 30, task_id: 100 }],
      ],
      [
        'champ inconnu',
        [{ recommendation: true, user_id: 30, task_id: 100, id: 1 }],
      ],
      [
        'corps non tableau',
        { recommendation: true, user_id: 30, task_id: 100 },
      ],
    ])('rejette un DTO invalide (%s)', async (_label, body) => {
      await request(app.getHttpServer())
        .post('/feedback/5')
        .set(auth(1, user_role.volunteer))
        .send(body)
        .expect(400);
      expect(feedbackService.createMany).not.toHaveBeenCalled();
    });

    it('rejette un eventId non numérique', async () => {
      await request(app.getHttpServer())
        .post('/feedback/abc')
        .set(auth(1, user_role.volunteer))
        .send(valid)
        .expect(400);
    });

    it('transmet eventId, DTO validés et utilisateur au service', async () => {
      await request(app.getHttpServer())
        .post('/feedback/5')
        .set(auth(1, user_role.volunteer))
        .send(valid)
        .expect(201);
      expect(feedbackService.createMany).toHaveBeenCalledWith(
        5,
        valid,
        expect.objectContaining({ userId: 1 }),
      );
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
