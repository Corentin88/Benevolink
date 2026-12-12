/**
 * Associations (jalon 2a) — tests HTTP : vrais AuthGuard/RolesGuard/ValidationPipe,
 * ClubService simulé. Vérifie 401 sans jeton, 403 admin-only, 400 DTO invalides,
 * absence de collision de routes et transmission de l'utilisateur au service.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService } from 'src/auth/session.service';
import { ClubController } from './club.controller';
import { ClubService } from './club.service';
import { ClubMembershipService } from './club-membership.service';

const SECRET = 'test-secret-club-2a';

type Method = 'get' | 'post' | 'patch' | 'delete';

// Routes de gestion (tout utilisateur connecté, droits contrôlés par le service)
const MEMBER_ROUTES: [Method, string, string][] = [
  ['get', '/club/mine', 'findMine'],
  ['get', '/club/list/1', 'findAllByOwner'],
  ['get', '/club/invitations/me', 'myInvitations'],
  ['post', '/club/invitations/3/accept', 'acceptInvitation'],
  ['post', '/club/invitations/3/decline', 'declineInvitation'],
  ['get', '/club/transfers/me', 'myTransfers'],
  ['post', '/club/transfers/4/accept', 'acceptTransfer'],
  ['post', '/club/transfers/4/decline', 'declineTransfer'],
  ['patch', '/club/10', 'update'],
  ['delete', '/club/10', 'remove'],
  ['post', '/club/10/archive', 'archive'],
  ['post', '/club/10/reactivate', 'reactivate'],
  ['get', '/club/10/managers', 'getManagers'],
  ['delete', '/club/10/managers/5', 'removeManager'],
  ['get', '/club/10/invitations', 'listInvitations'],
  ['post', '/club/10/invitations', 'createInvitation'],
  ['delete', '/club/10/invitations/3', 'revokeInvitation'],
  ['post', '/club/10/transfer', 'requestTransfer'],
  ['delete', '/club/10/transfer', 'cancelTransfer'],
];

const ADMIN_ROUTES: [Method, string, string, object][] = [
  ['get', '/club', 'findAll', {}],
  ['patch', '/club/10/verification', 'setVerification', { verified: true }],
  [
    'post',
    '/club/10/suspend',
    'suspend',
    { reason: 'Motif suffisamment long' },
  ],
  ['post', '/club/10/unsuspend', 'unsuspend', {}],
];

const VALID_BODIES: Record<string, object> = {
  createInvitation: { mail: 'invite@example.org' },
  requestTransfer: { toUserId: 5 },
  update: { name: 'Nouveau nom' },
};

describe('Associations — routes HTTP (jalon 2a)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const clubService: Record<string, jest.Mock> = Object.fromEntries(
    [...MEMBER_ROUTES.map((r) => r[2]), ...ADMIN_ROUTES.map((r) => r[2])]
      .concat(['findPublic', 'create'])
      .map((name) => [name, jest.fn().mockResolvedValue({ ok: true })]),
  );

  const as = (userId: number, role: user_role) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role })}`,
  });

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [ClubController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        { provide: ClubService, useValue: clubService },
        { provide: ClubMembershipService, useValue: clubService },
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

  describe('401 sans authentification', () => {
    it.each([...MEMBER_ROUTES, ...ADMIN_ROUTES])(
      '%s %s',
      async (method, url, handler) => {
        await request(app.getHttpServer())
          [method](url)
          .send(VALID_BODIES[handler] ?? {})
          .expect(401);
        expect(clubService[handler]).not.toHaveBeenCalled();
      },
    );
  });

  describe('routes de gestion ouvertes à tout utilisateur connecté (y compris volunteer)', () => {
    it.each(MEMBER_ROUTES)('%s %s → %s', async (method, url, handler) => {
      const res = await request(app.getHttpServer())
        [method](url)
        .set(as(1, user_role.volunteer))
        .send(VALID_BODIES[handler] ?? {});
      expect(res.status).toBeLessThan(300);
      expect(clubService[handler]).toHaveBeenCalledTimes(1);
    });

    it("transmet l'utilisateur authentifié (jamais un id client) au service", async () => {
      await request(app.getHttpServer())
        .post('/club/10/transfer')
        .set(as(7, user_role.volunteer))
        .send({ toUserId: 5 })
        .expect(201);
      expect(clubService.requestTransfer).toHaveBeenCalledWith(
        10,
        5,
        expect.objectContaining({ userId: 7 }),
      );
    });

    it('GET /club/list/:id refusé pour la liste d’un autre utilisateur', async () => {
      await request(app.getHttpServer())
        .get('/club/list/2')
        .set(as(1, user_role.volunteer))
        .expect(403);
    });
  });

  describe('routes admin', () => {
    it.each(ADMIN_ROUTES)(
      '%s %s refusé à un compte non admin',
      async (method, url, handler, body) => {
        for (const role of [user_role.volunteer]) {
          await request(app.getHttpServer())
            [method](url)
            .set(as(2, role))
            .send(body)
            .expect(403);
        }
        expect(clubService[handler]).not.toHaveBeenCalled();
      },
    );

    it.each(ADMIN_ROUTES)(
      '%s %s autorisé pour un admin',
      async (method, url, handler, body) => {
        const res = await request(app.getHttpServer())
          [method](url)
          .set(as(99, user_role.admin))
          .send(body);
        expect(res.status).toBeLessThan(300);
        expect(clubService[handler]).toHaveBeenCalledTimes(1);
      },
    );

    it('GET /club transmet les filtres et refuse une valeur inconnue', async () => {
      await request(app.getHttpServer())
        .get('/club?status=suspended&verification=verified')
        .set(as(99, user_role.admin))
        .expect(200);
      expect(clubService.findAll).toHaveBeenCalledWith({
        status: 'suspended',
        verification: 'verified',
      });
      await request(app.getHttpServer())
        .get('/club?status=deleted')
        .set(as(99, user_role.admin))
        .expect(400);
    });
  });

  describe('DTO invalides → 400', () => {
    const admin = () => as(99, user_role.admin);
    const member = () => as(1, user_role.volunteer);

    it.each([
      ['mail invalide', 'not-an-email'],
      ['mail absent', undefined],
      ['mail trop long', `${'a'.repeat(95)}@example.org`],
    ])('POST /club/:id/invitations — %s', async (_label, mail) => {
      await request(app.getHttpServer())
        .post('/club/10/invitations')
        .set(member())
        .send(mail === undefined ? {} : { mail })
        .expect(400);
      expect(clubService.createInvitation).not.toHaveBeenCalled();
    });

    it.each([
      ['non entier', 1.5],
      ['chaîne', 'abc'],
      ['négatif', -3],
      ['absent', undefined],
    ])('POST /club/:id/transfer — toUserId %s', async (_label, toUserId) => {
      await request(app.getHttpServer())
        .post('/club/10/transfer')
        .set(member())
        .send(toUserId === undefined ? {} : { toUserId })
        .expect(400);
      expect(clubService.requestTransfer).not.toHaveBeenCalled();
    });

    it.each([
      ['trop court', 'court'],
      ['absent', undefined],
    ])('POST /club/:id/suspend — reason %s', async (_label, reason) => {
      await request(app.getHttpServer())
        .post('/club/10/suspend')
        .set(admin())
        .send(reason === undefined ? {} : { reason })
        .expect(400);
      expect(clubService.suspend).not.toHaveBeenCalled();
    });

    it('PATCH /club/:id/verification — verified non booléen', async () => {
      await request(app.getHttpServer())
        .patch('/club/10/verification')
        .set(admin())
        .send({ verified: 'oui' })
        .expect(400);
    });

    it('identifiant non numérique', async () => {
      await request(app.getHttpServer())
        .post('/club/abc/archive')
        .set(member())
        .expect(400);
      await request(app.getHttpServer())
        .post('/club/invitations/abc/accept')
        .set(member())
        .expect(400);
    });

    it('champ inconnu refusé', async () => {
      await request(app.getHttpServer())
        .post('/club/10/invitations')
        .set(member())
        .send({ mail: 'a@example.org', role: 'owner' })
        .expect(400);
    });
  });

  describe('GET /club/:id (public, authentification optionnelle)', () => {
    it('accessible sans jeton (utilisateur indéfini)', async () => {
      await request(app.getHttpServer()).get('/club/10').expect(200);
      expect(clubService.findPublic).toHaveBeenCalledWith(10, undefined);
    });

    it('transmet l’utilisateur si un jeton valide est présent', async () => {
      await request(app.getHttpServer())
        .get('/club/10')
        .set(as(4, user_role.volunteer))
        .expect(200);
      expect(clubService.findPublic).toHaveBeenCalledWith(
        10,
        expect.objectContaining({ userId: 4 }),
      );
    });

    it('GET /club/mine n’est pas capturé par GET /club/:id', async () => {
      await request(app.getHttpServer())
        .get('/club/mine')
        .set(as(4, user_role.volunteer))
        .expect(200);
      expect(clubService.findMine).toHaveBeenCalledWith(4);
      expect(clubService.findPublic).not.toHaveBeenCalled();
    });
  });
});
