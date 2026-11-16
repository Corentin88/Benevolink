/**
 * Flux de session de bout en bout (HTTP, base benevolink_test) : connexion, navigation entre
 * routes protégées, restauration par le cookie après expiration du jeton d'accès, rotation du
 * refresh token, accès refusé sans fermeture de session, session réellement expirée.
 */
import {
  Controller,
  Get,
  INestApplication,
  Req,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { Roles } from 'src/utils/decorators/roles.decorators';
import type { AuthenticatedRequest } from './authenticated-request';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { SessionService } from './session.service';
import { UserService } from 'src/user/user.service';
import { AccountSecurityService } from './account-security/account-security.service';

/** Pages protégées simulées : une par espace, et une réservée aux admins. */
@Controller('probe')
class ProbeController {
  @Get('profile')
  profile(@Req() req: AuthenticatedRequest) {
    return { userId: req.user.userId };
  }

  @Get('events')
  events(@Req() req: AuthenticatedRequest) {
    return { userId: req.user.userId };
  }

  @Roles(user_role.admin)
  @Get('admin')
  admin() {
    return { ok: true };
  }
}

const MAIL = `session.flow.${Date.now()}@test.fr`;
const PASSWORD = 'MotDePasse-Test-123';

/** Cookie refresh_token renvoyé par une réponse (valeur jamais affichée). */
const refreshCookie = (res: request.Response) => {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const line = raw.find((c) => c.startsWith('refresh_token='));
  if (!line) throw new Error('cookie refresh_token absent');
  return { header: line.split(';')[0], attributes: line };
};

describe('Flux de session (intégration HTTP)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
  let userId: number;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: process.env.SECRET_KEY, global: true }),
      ],
      controllers: [AuthController, ProbeController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        PrismaService,
        SessionService,
        AuthService,
        {
          // Seules les lectures/écritures de compte utiles au flux, sur la vraie base de test
          provide: UserService,
          useFactory: (prisma: PrismaService) => ({
            findByEmailOrThrow: (mail: string) =>
              prisma.user.findUnique({ where: { mail } }),
            findOne: (id: number) =>
              prisma.user.findUniqueOrThrow({ where: { id } }),
            setRefreshToken: async (
              id: number,
              refreshToken: string | null,
            ) => {
              await prisma.user.update({
                where: { id },
                data: { refreshToken },
              });
            },
          }),
          inject: [PrismaService],
        },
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
    prisma = moduleRef.get(PrismaService);
    jwt = moduleRef.get(JwtService);
    const auth = moduleRef.get(AuthService);
    userId = (
      await prisma.user.create({
        data: {
          mail: MAIL,
          password: await auth.hash(PASSWORD),
          role: user_role.volunteer,
          email_verified_at: new Date(),
        },
      })
    ).id;
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { mail: MAIL } });
    } finally {
      await app.close();
      await prisma.$disconnect();
    }
  });

  const http = () => request(app.getHttpServer());
  const login = () =>
    http()
      .post('/auth/login')
      .send({ mail: MAIL, password: PASSWORD })
      .expect(201);
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('connexion puis navigation sur plusieurs pages protégées : jamais de 401', async () => {
    const res = await login();
    const { attributes } = refreshCookie(res);
    expect(attributes).toMatch(/HttpOnly/i);
    expect(attributes).toMatch(/Path=\/auth/);
    expect(attributes).toMatch(/SameSite=Strict/i);
    const token = res.body.accessToken as string;
    for (const page of ['/probe/profile', '/probe/events', '/probe/profile']) {
      const r = await http().get(page).set(bearer(token)).expect(200);
      expect(r.body.userId).toBe(userId);
    }
  });

  it('rechargement d’une page protégée : jeton perdu, session restaurée par le cookie', async () => {
    const { header } = refreshCookie(await login());
    // Le rechargement efface le jeton en mémoire : sans jeton, la page protégée répond 401…
    await http().get('/probe/profile').expect(401);
    // …et la restauration par le cookie rend un nouveau jeton valide
    const restored = await http()
      .get('/auth/refresh-token')
      .set('Cookie', header)
      .expect(200);
    expect(restored.body.user.id).toBe(userId);
    expect(restored.body).not.toHaveProperty('user.refreshToken');
    await http()
      .get('/probe/events')
      .set(bearer(restored.body.accessToken))
      .expect(200);
  });

  it('jeton d’accès expiré : 401 puis refresh valide et rejeu réussi', async () => {
    const { header } = refreshCookie(await login());
    const expired = await jwt.signAsync(
      { userId, role: user_role.volunteer },
      { secret: process.env.SECRET_KEY, expiresIn: -10, algorithm: 'HS256' },
    );
    await http().get('/probe/profile').set(bearer(expired)).expect(401);
    const refreshed = await http()
      .get('/auth/refresh-token')
      .set('Cookie', header)
      .expect(200);
    await http()
      .get('/probe/profile')
      .set(bearer(refreshed.body.accessToken))
      .expect(200);
  });

  it('rotation : un ancien refresh token déjà remplacé est refusé (d’où un refresh unique côté front)', async () => {
    const { header: first } = refreshCookie(await login());
    // Nouvel horodatage de jeton : la rotation produit un refresh token différent
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const rotated = await http()
      .get('/auth/refresh-token')
      .set('Cookie', first)
      .expect(200);
    const { header: second } = refreshCookie(rotated);
    expect(second).not.toBe(first);
    await http().get('/auth/refresh-token').set('Cookie', first).expect(401);
    await http().get('/auth/refresh-token').set('Cookie', second).expect(200);
  });

  it('accès refusé par les permissions : 403 sans fermer la session', async () => {
    const res = await login();
    const { header } = refreshCookie(res);
    const token = res.body.accessToken as string;
    await http().get('/probe/admin').set(bearer(token)).expect(403);
    await http().get('/probe/profile').set(bearer(token)).expect(200);
    await http().get('/auth/refresh-token').set('Cookie', header).expect(200);
  });

  it('session réellement expirée (déconnexion) : jeton et refresh refusés', async () => {
    const res = await login();
    const { header } = refreshCookie(res);
    const token = res.body.accessToken as string;
    await http().post('/auth/logout').set(bearer(token)).expect(201);
    await http().get('/probe/profile').set(bearer(token)).expect(401);
    await http().get('/auth/refresh-token').set('Cookie', header).expect(401);
  });
});
