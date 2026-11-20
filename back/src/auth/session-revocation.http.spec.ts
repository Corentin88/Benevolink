/**
 * Jetons invalides ou révoqués — tests unitaires (SessionService) et HTTP.
 * Vrais AuthGuard/RolesGuard/SessionService/AuthService/AuthController ; Prisma et services métier simulés.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { SessionService } from './session.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UserService } from 'src/user/user.service';
import { AccountSecurityService } from './account-security/account-security.service';
import { UserController } from 'src/user/user.controller';
import { EventController } from 'src/event/event.controller';
import { EventService } from 'src/event/event.service';

const SECRET = 'test-secret-session';
const REFRESH_SECRET = 'test-refresh-secret-session';

type Account = { role: user_role; refreshToken: string | null };

describe('SessionService', () => {
  const findUnique = jest.fn();
  const service = new SessionService({
    user: { findUnique },
  } as unknown as PrismaService);

  beforeEach(() => findUnique.mockReset());

  it('session active : compte existant, même rôle, refresh token présent', async () => {
    findUnique.mockResolvedValue({
      role: user_role.admin,
      refreshToken: 'hash',
      email_verified_at: null,
    });
    await expect(
      service.isActive({ userId: 1, role: user_role.admin }),
    ).resolves.toEqual({ emailVerified: false });
  });

  it('session active : expose l’état de vérification de l’adresse (même requête)', async () => {
    findUnique.mockResolvedValue({
      role: user_role.admin,
      refreshToken: 'hash',
      email_verified_at: new Date(),
    });
    await expect(
      service.isActive({ userId: 1, role: user_role.admin }),
    ).resolves.toEqual({ emailVerified: true });
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique.mock.calls[0][0].select).toEqual({
      role: true,
      refreshToken: true,
      email_verified_at: true,
      suspended_at: true,
    });
  });

  it('compte suspendu par l’administration (lot 7i) → révoquée', async () => {
    findUnique.mockResolvedValue({
      role: user_role.volunteer,
      refreshToken: 'hash',
      email_verified_at: new Date(),
      suspended_at: new Date(),
    });
    await expect(
      service.isActive({ userId: 1, role: user_role.volunteer }),
    ).resolves.toBeNull();
  });

  it('compte supprimé → révoquée', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.isActive({ userId: 1, role: user_role.admin }),
    ).resolves.toBeNull();
  });

  it('rôle modifié depuis l’émission du jeton → révoquée', async () => {
    findUnique.mockResolvedValue({
      role: user_role.volunteer,
      refreshToken: 'hash',
    });
    await expect(
      service.isActive({ userId: 1, role: user_role.admin }),
    ).resolves.toBeNull();
  });

  it.each([null, ''])(
    'déconnexion ou mot de passe réinitialisé (refreshToken=%p) → révoquée',
    async (refreshToken) => {
      findUnique.mockResolvedValue({ role: user_role.admin, refreshToken });
      await expect(
        service.isActive({ userId: 1, role: user_role.admin }),
      ).resolves.toBeNull();
    },
  );

  it.each([undefined, null, {}, { userId: '1', role: 'admin' }, { userId: 1 }])(
    'charge utile malformée %p → révoquée sans requête SQL',
    async (payload) => {
      await expect(service.isActive(payload as any)).resolves.toBeNull();
      expect(findUnique).not.toHaveBeenCalled();
    },
  );
});

describe('Jetons invalides ou révoqués (HTTP)', () => {
  let app: INestApplication<App>;
  const accountSecurity = {
    resendEmailVerification: jest.fn(),
    verifyEmail: jest.fn(),
    requestPasswordReset: jest.fn(),
    resetPassword: jest.fn(),
  };
  let jwt: JwtService;
  const accounts = new Map<number, Account>();

  const prisma = {
    user: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(accounts.get(where.id) ?? null),
      ),
    },
  };
  const userService = {
    findAll: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    setRefreshToken: jest.fn().mockResolvedValue(undefined),
  };
  const eventService = { findOne: jest.fn().mockResolvedValue({ id: 1 }) };

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const tokenFor = (userId: number, role: user_role) =>
    jwt.sign({ userId, role });

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    process.env.REFRESH_SECRET_KEY = REFRESH_SECRET;
    process.env.TIME_ACCESS_TOKEN = '30m';
    process.env.TIME_REFRESH_TOKEN = '1w';
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [AuthController, UserController, EventController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        SessionService,
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: UserService, useValue: userService },
        {
          provide: AccountSecurityService,
          useValue: accountSecurity,
        },
        { provide: EventService, useValue: eventService },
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
  beforeEach(() => {
    jest.clearAllMocks();
    accounts.clear();
    accounts.set(1, { role: user_role.admin, refreshToken: 'hash' });
  });

  describe('route protégée (GET /user, admin)', () => {
    it('jeton valide et session active → 200', async () => {
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(tokenFor(1, user_role.admin)))
        .expect(200);
    });

    it('admin rétrogradé : l’ancien jeton admin est refusé (401)', async () => {
      const token = tokenFor(1, user_role.admin);
      accounts.set(1, { role: user_role.volunteer, refreshToken: 'hash' });
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(token))
        .expect(401);
      expect(userService.findAll).not.toHaveBeenCalled();
    });

    it('compte supprimé → 401', async () => {
      const token = tokenFor(1, user_role.admin);
      accounts.delete(1);
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(token))
        .expect(401);
    });

    it('après déconnexion (refresh token effacé) → 401', async () => {
      const token = tokenFor(1, user_role.admin);
      accounts.set(1, { role: user_role.admin, refreshToken: null });
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(token))
        .expect(401);
    });

    it('signature invalide → 401', async () => {
      const forged = new JwtService({ secret: 'autre-secret' }).sign({
        userId: 1,
        role: user_role.admin,
      });
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(forged))
        .expect(401);
    });

    it('refresh token présenté comme jeton d’accès → 401', async () => {
      const refresh = jwt.sign(
        { userId: 1, role: user_role.admin },
        { secret: REFRESH_SECRET },
      );
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(refresh))
        .expect(401);
    });

    it('jeton expiré → 401', async () => {
      const expired = jwt.sign({
        userId: 1,
        role: user_role.admin,
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(expired))
        .expect(401);
    });

    it('algorithme "none" refusé → 401', async () => {
      const header = Buffer.from(
        JSON.stringify({ alg: 'none', typ: 'JWT' }),
      ).toString('base64url');
      const body = Buffer.from(
        JSON.stringify({ userId: 1, role: 'admin' }),
      ).toString('base64url');
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(`${header}.${body}.`))
        .expect(401);
    });

    it('rôle falsifié dans un jeton signé : refusé car différent du rôle en base', async () => {
      accounts.set(2, { role: user_role.volunteer, refreshToken: 'hash' });
      await request(app.getHttpServer())
        .get('/user')
        .set(bearer(tokenFor(2, user_role.admin)))
        .expect(401);
    });
  });

  describe('route publique (GET /event/:id)', () => {
    it('jeton révoqué : traité comme visiteur anonyme (aucun utilisateur transmis)', async () => {
      const token = tokenFor(1, user_role.admin);
      accounts.delete(1);
      await request(app.getHttpServer())
        .get('/event/1')
        .set(bearer(token))
        .expect(200);
      expect(eventService.findOne).toHaveBeenCalledWith(1, undefined);
    });

    it('jeton actif : utilisateur transmis au service', async () => {
      await request(app.getHttpServer())
        .get('/event/1')
        .set(bearer(tokenFor(1, user_role.admin)))
        .expect(200);
      expect(eventService.findOne).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ userId: 1, role: user_role.admin }),
      );
    });
  });

  describe('GET /auth/refresh-token', () => {
    it.each([
      ['sans cookie', undefined],
      ['cookie sans refresh token', 'autre=1'],
      [
        'refresh token mal signé',
        `refresh_token=${new JwtService({ secret: 'x' }).sign({ userId: 1, role: 'admin' })}`,
      ],
    ])('%s → 401 avec un message générique', async (_label, cookie) => {
      const req = request(app.getHttpServer()).get('/auth/refresh-token');
      if (cookie) req.set('Cookie', cookie);
      const res = await req.expect(401);
      expect(res.body.message).toBe('Session invalide');
      expect(userService.setRefreshToken).not.toHaveBeenCalled();
    });

    it('refresh token valide mais compte supprimé → 401 générique', async () => {
      const refresh = jwt.sign(
        { userId: 1, role: user_role.admin },
        { secret: REFRESH_SECRET },
      );
      userService.findOne.mockRejectedValue(new Error('User not found'));
      const res = await request(app.getHttpServer())
        .get('/auth/refresh-token')
        .set('Cookie', `refresh_token=${refresh}`)
        .expect(401);
      expect(res.body.message).toBe('Session invalide');
    });

    it('refresh valide : rotation, cookie HttpOnly/SameSite/Path et réponse sans donnée sensible', async () => {
      const refresh = jwt.sign(
        { userId: 1, role: user_role.admin },
        { secret: REFRESH_SECRET },
      );
      const hashed = await app.get(AuthService).hash(refresh);
      userService.findOne.mockResolvedValue({
        id: 1,
        role: user_role.admin,
        refreshToken: hashed,
        password: 'hash-mdp',
        mail: 'a@b.c',
        email_verified_at: new Date(),
      });

      const res = await request(app.getHttpServer())
        .get('/auth/refresh-token')
        .set('Cookie', `refresh_token=${refresh}`)
        .expect(200);

      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.user).toEqual({
        id: 1,
        role: user_role.admin,
        emailVerified: true,
      });
      const cookie = String(res.headers['set-cookie']);
      expect(cookie).toMatch(/refresh_token=[^;]+;/);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\/auth/);
      // Nouveau hash enregistré (rotation du refresh token)
      expect(userService.setRefreshToken).toHaveBeenCalledWith(
        1,
        expect.any(String),
      );
    });

    it('refresh token valide mais session fermée (hash effacé) → 401', async () => {
      const refresh = jwt.sign(
        { userId: 1, role: user_role.admin },
        { secret: REFRESH_SECRET },
      );
      userService.findOne.mockResolvedValue({
        id: 1,
        role: user_role.admin,
        refreshToken: null,
      });
      await request(app.getHttpServer())
        .get('/auth/refresh-token')
        .set('Cookie', `refresh_token=${refresh}`)
        .expect(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('efface le refresh token en base et le cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/logout')
        .set(bearer(tokenFor(1, user_role.admin)))
        .expect(201);
      expect(userService.setRefreshToken).toHaveBeenCalledWith(1, null);
      expect(String(res.headers['set-cookie'])).toMatch(
        /refresh_token=;.*Path=\/auth/,
      );
    });
  });
});
