/**
 * Lot 5c — préférences de notification (HTTP) : authentification obligatoire, compte déduit du
 * jeton (jamais du corps), DTO strict. Vrais AuthGuard / RolesGuard / SessionService ;
 * NotificationService simulé.
 */
import { randomBytes } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService, credentialVersion } from 'src/auth/session.service';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';

// Valeurs sensibles générées en mémoire à chaque exécution
const SECRET = randomBytes(32).toString('base64url');
const PASSWORD_HASH = randomBytes(24).toString('base64url');

describe('Préférences de notification (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const service = {
    getPreferences: jest.fn().mockResolvedValue({ missionReminderEmail: true }),
    updatePreferences: jest.fn().mockResolvedValue({}),
  };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        role: user_role.volunteer,
        refreshToken: 'hash',
        password: PASSWORD_HASH,
        email_verified_at: new Date(),
      }),
    },
  };
  const auth = () => ({
    Authorization: `Bearer ${jwt.sign({
      userId: 7,
      role: user_role.volunteer,
      sv: credentialVersion(PASSWORD_HASH),
    })}`,
  });

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [NotificationController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        SessionService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationService, useValue: service },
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

  it('401 sans jeton (lecture et modification)', async () => {
    await request(app.getHttpServer())
      .get('/notifications/preferences')
      .expect(401);
    await request(app.getHttpServer())
      .patch('/notifications/preferences')
      .send({ infoEmail: false })
      .expect(401);
    expect(service.updatePreferences).not.toHaveBeenCalled();
  });

  it('lecture et mise à jour du seul compte du jeton', async () => {
    await request(app.getHttpServer())
      .get('/notifications/preferences')
      .set(auth())
      .expect(200);
    expect(service.getPreferences.mock.calls[0][0].userId).toBe(7);
    await request(app.getHttpServer())
      .patch('/notifications/preferences')
      .set(auth())
      .send({ missionReminderEmail: false })
      .expect(200);
    expect(service.updatePreferences).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7 }),
      { missionReminderEmail: false },
    );
  });

  it.each([
    { infoEmail: 'non' },
    { userId: 8, infoEmail: false },
    { securityEmail: false },
  ])('400 sur corps invalide %p', async (body) => {
    await request(app.getHttpServer())
      .patch('/notifications/preferences')
      .set(auth())
      .send(body)
      .expect(400);
    expect(service.updatePreferences).not.toHaveBeenCalled();
  });
});
