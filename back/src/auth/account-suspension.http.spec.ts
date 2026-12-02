/**
 * Lot 7i — refus de connexion et de renouvellement d'un compte suspendu (tests HTTP).
 * Vrais AuthGuard/RolesGuard et AuthController ; services simulés.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { SessionService } from './session.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UserService } from 'src/user/user.service';
import { AccountSecurityService } from './account-security/account-security.service';

const SECRET = 'test-secret-suspension';
const REFRESH = 'test-refresh-suspension';

describe('Compte suspendu — /auth (HTTP)', () => {
  let app: INestApplication<App>;
  const account = (suspended: boolean) => ({
    id: 7,
    mail: 'suspendu@example.org',
    password: 'hash',
    role: 'volunteer',
    refreshToken: 'stored',
    email_verified_at: new Date(),
    deleted_at: null,
    suspended_at: suspended ? new Date() : null,
  });
  const userService = {
    findByEmailOrThrow: jest.fn(),
    findOne: jest.fn(),
    setRefreshToken: jest.fn(),
  };
  const compare = jest.fn();
  const authService = {
    compare,
    // Comportement réel : sans empreinte (compte inconnu), refus après vérification factice
    verifyLoginPassword: jest.fn(
      (hashed: string | null | undefined, password: string) =>
        hashed ? compare(hashed, password) : Promise.resolve(false),
    ),
    _createUserTokens: jest.fn().mockResolvedValue({
      accessToken: 'a',
      refreshToken: 'r',
    }),
    insertCookie: jest.fn((_n: string, _c: string, res: unknown) => res),
    extractTokenFromCookie: jest.fn().mockReturnValue('cookie-token'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.SECRET_KEY = SECRET;
    process.env.REFRESH_SECRET_KEY = REFRESH;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [AuthController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: SessionService,
          useValue: { isActive: jest.fn().mockResolvedValue(null) },
        },
        { provide: AuthService, useValue: authService },
        { provide: UserService, useValue: userService },
        { provide: AccountSecurityService, useValue: {} },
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

  afterEach(async () => {
    await app.close();
  });

  const login = () =>
    request(app.getHttpServer())
      .post('/auth/login')
      .send({ mail: 'suspendu@example.org', password: 'bon-mot-de-passe' });

  it('mot de passe correct + compte suspendu → 403 ACCOUNT_SUSPENDED, aucun jeton émis', async () => {
    userService.findByEmailOrThrow.mockResolvedValue(account(true));
    authService.compare.mockResolvedValue(true);
    const res = await login();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
    expect(authService._createUserTokens).not.toHaveBeenCalled();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('mauvais mot de passe sur un compte suspendu → 400 générique (suspension non révélée)', async () => {
    userService.findByEmailOrThrow.mockResolvedValue(account(true));
    authService.compare.mockResolvedValue(false);
    const res = await login();
    expect(res.status).toBe(400);
    expect(res.body.code).toBeUndefined();
  });

  it('compte actif → connexion acceptée', async () => {
    userService.findByEmailOrThrow.mockResolvedValue(account(false));
    authService.compare.mockResolvedValue(true);
    const res = await login();
    expect(res.status).toBe(201);
    expect(authService._createUserTokens).toHaveBeenCalledTimes(1);
  });

  it('renouvellement de session refusé pour un compte suspendu', async () => {
    const jwt = new JwtService();
    const token = await jwt.signAsync(
      { userId: 7, role: 'volunteer' },
      { secret: REFRESH, algorithm: 'HS256', expiresIn: '1h' },
    );
    authService.extractTokenFromCookie.mockReturnValue(token);
    authService.compare.mockResolvedValue(true);
    userService.findOne.mockResolvedValue(account(true));
    const res = await request(app.getHttpServer())
      .get('/auth/refresh-token')
      .set('Cookie', `refresh_token=${token}`);
    expect(res.status).toBe(401);
    expect(authService._createUserTokens).not.toHaveBeenCalled();
  });
});
