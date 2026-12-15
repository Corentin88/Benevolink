/**
 * Jalon 2b — vérification d'e-mail et mot de passe oublié : tests HTTP.
 * Vrais AuthGuard/RolesGuard/ThrottlerGuard/ValidationPipe et AuthController ;
 * services simulés (aucun accès base, aucun envoi d'e-mail).
 */
import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { SessionService } from './session.service';
import { AuthController, FORGOT_LIMIT } from './auth.controller';
import { AuthService } from './auth.service';
import { UserService } from 'src/user/user.service';
import {
  AccountSecurityService,
  FORGOT_PASSWORD_MESSAGE,
  INVALID_LINK_MESSAGE,
} from './account-security/account-security.service';

const SECRET = 'test-secret-account-security';
const VALID_TOKEN = 'a'.repeat(43);

describe('Sécurité du compte (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  const accountSecurity = {
    resendEmailVerification: jest.fn(),
    verifyEmail: jest.fn(),
    requestPasswordReset: jest.fn(),
    resetPassword: jest.fn(),
  };
  const session = { isActive: jest.fn() };
  const userService = {
    countByEmail: jest.fn(),
    create: jest.fn(),
    findByEmailOrThrow: jest.fn(),
  };
  const compare = jest.fn().mockResolvedValue(true);
  const authService = {
    compare,
    // Comportement réel : sans empreinte (compte inconnu), refus après vérification factice
    verifyLoginPassword: jest.fn(
      (hashed: string | null | undefined, password: string) =>
        hashed ? compare(hashed, password) : Promise.resolve(false),
    ),
    _createUserTokens: jest
      .fn()
      .mockResolvedValue({ accessToken: 'acc', refreshToken: 'ref' }),
    insertCookie: jest.fn(),
  };

  const auth = (userId = 5, role: user_role = user_role.volunteer) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role })}`,
  });
  const http = () => request(app.getHttpServer());

  // Nouvelle application par test : compteurs de limitation remis à zéro
  beforeEach(async () => {
    jest.clearAllMocks();
    session.isActive.mockResolvedValue({ emailVerified: false });
    accountSecurity.resendEmailVerification.mockResolvedValue({ sent: true });
    accountSecurity.verifyEmail.mockResolvedValue({ verified: true });
    accountSecurity.requestPasswordReset.mockResolvedValue(undefined);
    accountSecurity.resetPassword.mockResolvedValue({ reset: true });
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: SECRET, global: true }),
        ThrottlerModule.forRoot({ throttlers: [{ ttl: 60000, limit: 150 }] }),
      ],
      controllers: [AuthController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: SessionService, useValue: session },
        { provide: AuthService, useValue: authService },
        { provide: UserService, useValue: userService },
        { provide: AccountSecurityService, useValue: accountSecurity },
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

  afterEach(() => app.close());

  it('refuse la connexion au compte fictif avec la même réponse qu’à une adresse inconnue', async () => {
    userService.findByEmailOrThrow.mockResolvedValueOnce({
      id: 8,
      role: user_role.volunteer,
      password: 'empreinte-simulée',
      demo_key: 'benevole-fictif',
    });
    const body = {
      mail: 'benevole@demo.benevolink.invalid',
      password: randomBytes(16).toString('base64url'),
    };
    const demo = await http().post('/auth/login').send(body).expect(400);
    userService.findByEmailOrThrow.mockResolvedValueOnce(null);
    const unknown = await http().post('/auth/login').send(body).expect(400);
    expect(demo.body).toEqual(unknown.body);
    expect(authService.verifyLoginPassword).toHaveBeenNthCalledWith(
      1,
      undefined,
      body.password,
    );
    expect(authService._createUserTokens).not.toHaveBeenCalled();
  });

  describe('POST /auth/verify-email/send (connecté)', () => {
    it('401 sans jeton', async () => {
      await http().post('/auth/verify-email/send').expect(401);
      expect(accountSecurity.resendEmailVerification).not.toHaveBeenCalled();
    });

    it('202 { sent: true } pour l’utilisateur du jeton (jamais un id client)', async () => {
      const res = await http()
        .post('/auth/verify-email/send')
        .set(auth(5))
        .send({ userId: 99 })
        .expect(202);
      expect(res.body).toEqual({ sent: true });
      expect(accountSecurity.resendEmailVerification).toHaveBeenCalledWith(5);
    });

    it('409 EMAIL_ALREADY_VERIFIED et 429 transmis tels quels', async () => {
      accountSecurity.resendEmailVerification.mockRejectedValueOnce(
        new ConflictException({
          statusCode: 409,
          message: 'Votre adresse e-mail est déjà vérifiée.',
          code: 'EMAIL_ALREADY_VERIFIED',
        }),
      );
      const conflict = await http()
        .post('/auth/verify-email/send')
        .set(auth())
        .expect(409);
      expect(conflict.body.code).toBe('EMAIL_ALREADY_VERIFIED');

      accountSecurity.resendEmailVerification.mockRejectedValueOnce(
        new HttpException({ statusCode: 429, message: 'Patientez' }, 429),
      );
      const tooMany = await http()
        .post('/auth/verify-email/send')
        .set(auth())
        .expect(429);
      expect(tooMany.body.message).toBe('Patientez');
    });

    it('limité à 5 demandes par heure', async () => {
      for (let i = 0; i < 5; i++) {
        await http().post('/auth/verify-email/send').set(auth()).expect(202);
      }
      await http().post('/auth/verify-email/send').set(auth()).expect(429);
    });
  });

  describe('POST /auth/verify-email (public)', () => {
    it('200 { verified: true } sans authentification', async () => {
      const res = await http()
        .post('/auth/verify-email')
        .send({ token: VALID_TOKEN })
        .expect(200);
      expect(res.body).toEqual({ verified: true });
      expect(accountSecurity.verifyEmail).toHaveBeenCalledWith(VALID_TOKEN);
    });

    it.each([
      ['corps vide', {}],
      ['jeton vide', { token: '' }],
      ['jeton non textuel', { token: 123 }],
      ['jeton trop long', { token: 'a'.repeat(300) }],
      ['champ inconnu', { token: VALID_TOKEN, userId: 1 }],
    ])('400 si DTO invalide (%s)', async (_label, body) => {
      await http().post('/auth/verify-email').send(body).expect(400);
      expect(accountSecurity.verifyEmail).not.toHaveBeenCalled();
    });

    it('400 générique si le lien est invalide', async () => {
      accountSecurity.verifyEmail.mockRejectedValueOnce(
        new BadRequestException(INVALID_LINK_MESSAGE),
      );
      const res = await http()
        .post('/auth/verify-email')
        .send({ token: VALID_TOKEN })
        .expect(400);
      expect(res.body.message).toBe(INVALID_LINK_MESSAGE);
    });
  });

  describe('POST /auth/password/forgot (public)', () => {
    it('202 et réponse identique pour un compte existant, inexistant ou de casse différente', async () => {
      const bodies: unknown[] = [];
      for (const mail of [
        'existe@example.org',
        'inconnu@example.org',
        'EXISTE@Example.org',
      ]) {
        const res = await http()
          .post('/auth/password/forgot')
          .send({ mail })
          .expect(202);
        bodies.push(res.body);
      }
      expect(bodies).toEqual([
        { message: FORGOT_PASSWORD_MESSAGE },
        { message: FORGOT_PASSWORD_MESSAGE },
        { message: FORGOT_PASSWORD_MESSAGE },
      ]);
    });

    it('répond sans attendre le traitement (jeton, envoi)', async () => {
      accountSecurity.requestPasswordReset.mockReturnValueOnce(
        new Promise(() => undefined), // ne se termine jamais
      );
      await http()
        .post('/auth/password/forgot')
        .send({ mail: 'lent@example.org' })
        .expect(202);
      expect(accountSecurity.requestPasswordReset).toHaveBeenCalledWith(
        'lent@example.org',
      );
    });

    it('202 même si le traitement échoue', async () => {
      accountSecurity.requestPasswordReset.mockRejectedValueOnce(
        new Error('smtp'),
      );
      await http()
        .post('/auth/password/forgot')
        .send({ mail: 'x@example.org' })
        .expect(202);
    });

    it.each([
      ['corps vide', {}],
      ['mail invalide', { mail: 'pas-un-mail' }],
      ['champ inconnu', { mail: 'x@example.org', role: 'admin' }],
    ])('400 si DTO invalide (%s)', async (_label, body) => {
      await http().post('/auth/password/forgot').send(body).expect(400);
      expect(accountSecurity.requestPasswordReset).not.toHaveBeenCalled();
    });

    it(`limité à ${FORGOT_LIMIT} demandes par heure et par IP`, async () => {
      for (let i = 0; i < FORGOT_LIMIT; i++) {
        await http()
          .post('/auth/password/forgot')
          .send({ mail: `c${i}@example.org` })
          .expect(202);
      }
      await http()
        .post('/auth/password/forgot')
        .send({ mail: 'c9@example.org' })
        .expect(429);
    });
  });

  describe('POST /auth/password/reset (public)', () => {
    it('200 { reset: true } sans authentification', async () => {
      const res = await http()
        .post('/auth/password/reset')
        .send({ token: VALID_TOKEN, password: 'nouveau-mdp' })
        .expect(200);
      expect(res.body).toEqual({ reset: true });
      expect(accountSecurity.resetPassword).toHaveBeenCalledWith(
        VALID_TOKEN,
        'nouveau-mdp',
      );
    });

    it.each([
      ['mot de passe trop court', { token: VALID_TOKEN, password: 'court' }],
      ['mot de passe absent', { token: VALID_TOKEN }],
      ['jeton absent', { password: 'nouveau-mdp' }],
      [
        'champ inconnu',
        { token: VALID_TOKEN, password: 'nouveau-mdp', userId: 1 },
      ],
    ])('400 si DTO invalide (%s)', async (_label, body) => {
      await http().post('/auth/password/reset').send(body).expect(400);
      expect(accountSecurity.resetPassword).not.toHaveBeenCalled();
    });

    it('400 générique si le lien est invalide', async () => {
      accountSecurity.resetPassword.mockRejectedValueOnce(
        new BadRequestException(INVALID_LINK_MESSAGE),
      );
      const res = await http()
        .post('/auth/password/reset')
        .send({ token: VALID_TOKEN, password: 'nouveau-mdp' })
        .expect(400);
      expect(res.body.message).toBe(INVALID_LINK_MESSAGE);
    });
  });

  describe('user.emailVerified dans les réponses', () => {
    it('login : emailVerified sans mail, mot de passe ni date interne', async () => {
      userService.findByEmailOrThrow.mockResolvedValue({
        id: 3,
        mail: 'a@example.org',
        password: 'hash',
        refreshToken: null,
        role: user_role.volunteer,
        email_verified_at: null,
      });
      const res = await http()
        .post('/auth/login')
        .send({ mail: 'a@example.org', password: 'motdepasse' })
        .expect(201);
      expect(res.body.user).toEqual({
        id: 3,
        role: user_role.volunteer,
        emailVerified: false,
      });
    });

    it('signup : compte créé non vérifié', async () => {
      userService.countByEmail.mockResolvedValue(0);
      userService.create.mockResolvedValue({
        id: 4,
        mail: 'n@example.org',
        role: user_role.volunteer,
        email_verified_at: null,
      });
      const res = await http()
        .post('/auth/signup')
        .send({
          mail: 'n@example.org',
          password: 'motdepasse',
          role: 'volunteer',
          profil: { first_name: 'A', last_name: 'B' },
        })
        .expect(201);
      expect(res.body.emailVerified).toBe(false);
    });
  });
});
