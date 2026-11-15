/**
 * Limitation de fréquence sur /auth/login et /auth/signup — tests HTTP.
 * Vrais AuthGuard/RolesGuard/ThrottlerGuard et AuthController ; services simulés.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { SessionService } from './session.service';
import { AuthController, LOGIN_LIMIT, SIGNUP_LIMIT } from './auth.controller';
import { AuthService } from './auth.service';
import { UserService } from 'src/user/user.service';
import { AccountSecurityService } from './account-security/account-security.service';

const SECRET = 'test-secret-throttle';

describe('Limitation de fréquence /auth (HTTP)', () => {
  let app: INestApplication<App>;
  const accountSecurity = {
    resendEmailVerification: jest.fn(),
    verifyEmail: jest.fn(),
    requestPasswordReset: jest.fn(),
    resetPassword: jest.fn(),
  };
  const userService = {
    findByEmailOrThrow: jest.fn().mockResolvedValue(null),
    countByEmail: jest.fn().mockResolvedValue(0),
    create: jest.fn().mockResolvedValue({ id: 1 }),
  };

  const badLogin = { mail: 'inconnu@example.org', password: 'mauvais-mdp' };
  const signupBody = (i: number) => ({
    mail: `compte${i}@example.org`,
    password: 'motdepasse-solide',
    role: 'volunteer',
    profil: { first_name: 'A', last_name: 'B' },
  });

  // Nouvelle application (donc compteurs remis à zéro) pour chaque test
  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: SECRET, global: true }),
        // Même limite globale que AppModule
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 150 }] }),
      ],
      controllers: [AuthController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        { provide: AuthService, useValue: {} },
        { provide: UserService, useValue: userService },
        {
          provide: AccountSecurityService,
          useValue: accountSecurity,
        },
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
  });

  afterEach(() => app.close());

  it(`POST /auth/login : ${LOGIN_LIMIT} tentatives acceptées puis 429`, async () => {
    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send(badLogin)
        .expect(400);
    }
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send(badLogin)
      .expect(429);
    expect(res.headers['retry-after']).toBeDefined();
    // La requête bloquée n'atteint pas la vérification des identifiants
    expect(userService.findByEmailOrThrow).toHaveBeenCalledTimes(LOGIN_LIMIT);
  });

  it('POST /auth/login : la limite vaut aussi pour des comptes différents (même IP)', async () => {
    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ ...badLogin, mail: `u${i}@example.org` })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ ...badLogin, mail: 'autre@example.org' })
      .expect(429);
  });

  it(`POST /auth/signup : ${SIGNUP_LIMIT} inscriptions acceptées puis 429`, async () => {
    for (let i = 0; i < SIGNUP_LIMIT; i++) {
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send(signupBody(i))
        .expect(201);
    }
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send(signupBody(99))
      .expect(429);
    expect(userService.create).toHaveBeenCalledTimes(SIGNUP_LIMIT);
  });

  it('les compteurs sont propres à chaque route : saturer login ne bloque pas signup', async () => {
    for (let i = 0; i <= LOGIN_LIMIT; i++) {
      await request(app.getHttpServer()).post('/auth/login').send(badLogin);
    }
    await request(app.getHttpServer())
      .post('/auth/login')
      .send(badLogin)
      .expect(429);
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send(signupBody(1))
      .expect(201);
  });

  it('les requêtes invalides (DTO) sont aussi comptées', async () => {
    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ mail: 'pas-un-mail' })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post('/auth/login')
      .send(badLogin)
      .expect(429);
  });
});
