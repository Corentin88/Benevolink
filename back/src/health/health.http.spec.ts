/**
 * Vivacité — tests HTTP. Vrais AuthGuard / RolesGuard globaux et vrai intercepteur de
 * journalisation : la route est publique, répond 200 sans jeton et sans aucun accès à la base
 * (session jamais consultée).
 */
import { INestApplication } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService } from 'src/auth/session.service';
import { LoggingInterceptor } from 'src/utils/interceptors/logging.interceptor';
import { HealthController } from './health.controller';

describe('GET /health (vivacité)', () => {
  let app: INestApplication<App>;
  const sessions = { isActive: jest.fn() };

  beforeAll(async () => {
    process.env.SECRET_KEY = 'test-secret-health';
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: 'test-secret-health', global: true }),
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
        { provide: SessionService, useValue: sessions },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('accessible sans authentification : 200 et réponse minimale', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(sessions.isActive).not.toHaveBeenCalled();
  });

  it('aucune information sensible : ni version, configuration, environnement ni en-tête technique', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(Object.keys(res.body as object)).toEqual(['status']);
    const raw = JSON.stringify(res.body);
    for (const leak of [
      'version',
      'env',
      'database',
      'mysql',
      'secret',
      'node',
    ])
      expect(raw.toLowerCase()).not.toContain(leak);
    expect(res.headers['x-correlation-id']).toBeUndefined();
  });

  it('jeton invalide : la route reste publique (aucun refus, aucune lecture de session)', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .set('Authorization', 'Bearer jeton-invalide')
      .expect(200);
    expect(sessions.isActive).not.toHaveBeenCalled();
  });

  it('ancienne racine GET / : plus de réponse de démonstration', async () => {
    await request(app.getHttpServer()).get('/').expect(404);
  });
});
