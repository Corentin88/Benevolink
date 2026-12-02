/**
 * Limitation de fréquence sur /auth/login et /auth/signup — tests HTTP.
 * Vrais AuthGuard/RolesGuard/ThrottlerGuard et AuthController ; services simulés.
 */
import { randomBytes } from 'node:crypto';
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
import { configureHttpServer, TrustedProxies } from 'src/utils/trust-proxy';

// Valeurs sensibles générées en mémoire à chaque exécution (jamais écrites dans le dépôt)
const SECRET = randomBytes(32).toString('base64url');
const WRONG_PASSWORD = randomBytes(12).toString('base64url');
const SIGNUP_PASSWORD = randomBytes(16).toString('base64url');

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

  const badLogin = { mail: 'inconnu@example.org', password: WRONG_PASSWORD };
  const signupBody = (i: number) => ({
    mail: `compte${i}@example.org`,
    password: SIGNUP_PASSWORD,
    role: 'volunteer',
    profil: { first_name: 'A', last_name: 'B' },
  });

  // Le client de test (supertest) se connecte en boucle locale : il joue le rôle du pair TCP
  const LOOPBACK = ['127.0.0.1', '::1'];
  // nginx de Docker (le pair de test n'est PAS celui-ci : accès direct d'un autre conteneur)
  const NGINX_ONLY = ['172.29.0.5'];
  let stopRefresh: () => void = () => undefined;

  /**
   * Nouvelle application (donc compteurs remis à zéro), avec la configuration HTTP de main.ts.
   * `trusted` : proxys de confiance (TRUSTED_PROXIES) ; vide = aucun, comme sans la variable.
   */
  const build = async (trusted: string[]) => {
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
        {
          provide: AuthService,
          useValue: { verifyLoginPassword: jest.fn().mockResolvedValue(false) },
        },
        { provide: UserService, useValue: userService },
        {
          provide: AccountSecurityService,
          useValue: accountSecurity,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    // Instance Express : même réglage que main.ts (NestExpressApplication.set / disable)
    stopRefresh = await configureHttpServer(
      app.getHttpAdapter().getInstance(),
      trusted,
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  };

  beforeEach(() => build(LOOPBACK));

  afterEach(async () => {
    stopRefresh();
    await app.close();
  });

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

  describe('derrière le proxy nginx (X-Forwarded-For)', () => {
    // Adresses de documentation (RFC 5737), publiques : jamais traitées comme proxys
    const clientA = '203.0.113.10';
    const clientB = '198.51.100.20';
    const login = (forwardedFor: string) =>
      request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Forwarded-For', forwardedFor)
        .send(badLogin);

    it('nginx non reconnu comme proxy de confiance : tous les visiteurs partagent son compteur (constat S1)', async () => {
      await app.close();
      await build([]);
      for (let i = 0; i < LOGIN_LIMIT; i++) await login(clientA).expect(400);
      // Un autre visiteur est bloqué par les échecs du premier : déni de service de la connexion
      await login(clientB).expect(429);
    });

    it('chaque client a son propre compteur', async () => {
      for (let i = 0; i < LOGIN_LIMIT; i++) await login(clientA).expect(400);
      await login(clientA).expect(429);
      await login(clientB).expect(400);
    });

    it('chaîne X-Forwarded-For : seule la dernière adresse (écrite par nginx) est retenue', async () => {
      for (let i = 0; i < LOGIN_LIMIT; i++)
        await login(`192.0.2.${i + 1}, ${clientA}`).expect(400);
      await login(`192.0.2.99, ${clientA}`).expect(429);
    });

    it('accès direct depuis un réseau privé (pair ≠ nginx) : X-Forwarded-For ignoré, aucun contournement', async () => {
      await app.close();
      await build(NGINX_ONLY);
      // Chaque requête prétend venir d'un visiteur différent : toutes comptées sous le pair réel
      for (let i = 0; i < LOGIN_LIMIT; i++)
        await login(`203.0.113.${i + 1}`).expect(400);
      await login('198.51.100.99').expect(429);
    });
  });
});

describe('TrustedProxies (TRUSTED_PROXIES)', () => {
  it('nom de conteneur résolu ; seul le pair direct (rang 0) est de confiance', async () => {
    const proxies = new TrustedProxies(['benevolink-frontend-1'], () =>
      Promise.resolve(['172.29.0.5']),
    );
    await proxies.refresh();
    expect(proxies.trust('172.29.0.5', 0)).toBe(true);
    expect(proxies.trust('::ffff:172.29.0.5', 0)).toBe(true);
    expect(proxies.trust('172.29.0.5', 1)).toBe(false);
    // Autre conteneur d'un réseau privé partagé (phpMyAdmin, MariaDB…)
    expect(proxies.trust('172.19.0.4', 0)).toBe(false);
  });

  it('conteneur recréé : nouvelle adresse adoptée, ancienne oubliée ; nom introuvable = aucune confiance', async () => {
    let current: string[] | null = ['172.29.0.5'];
    const proxies = new TrustedProxies(['benevolink-frontend-1'], () =>
      current
        ? Promise.resolve(current)
        : Promise.reject(new Error('ENOTFOUND')),
    );
    await proxies.refresh();
    current = ['172.29.0.9'];
    await proxies.refresh();
    expect(proxies.trust('172.29.0.5', 0)).toBe(false);
    expect(proxies.trust('172.29.0.9', 0)).toBe(true);
    current = null;
    await proxies.refresh();
    expect(proxies.trust('172.29.0.9', 0)).toBe(false);
  });

  it('adresses IP acceptées telles quelles, sans résolution ; aucune entrée = aucune confiance', async () => {
    const resolve = jest.fn();
    const proxies = new TrustedProxies(['10.0.0.2', '::1'], resolve);
    await proxies.refresh();
    expect(resolve).not.toHaveBeenCalled();
    expect(proxies.trust('10.0.0.2', 0)).toBe(true);
    expect(proxies.trust('::1', 0)).toBe(true);
    const none = new TrustedProxies([]);
    await none.refresh();
    expect(none.trust('127.0.0.1', 0)).toBe(false);
  });
});
