/**
 * Lot 8 — routes HTTP : vrais AuthGuard / RolesGuard et contrôleur, services simulés.
 * Lectures de découverte publiques (le jeton facultatif ne sert qu'à l'état des favoris) ;
 * favoris, suivis, lieux, recherches, historique, calendrier et gestion de la galerie réservés
 * au compte connecté, identifiant toujours tiré du jeton (jamais d'un paramètre).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Readable } from 'node:stream';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService } from 'src/auth/session.service';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryService } from './discovery.service';
import { EngagementCalendarService } from './engagement-calendar.service';
import { EventMediaService } from './event-media.service';
import { FavoritesService } from './favorites.service';
import { GeoService } from './geo.service';
import { HomeService } from './home.service';
import { MeService } from './me.service';
import { SavedSearchService } from './saved-search.service';

const SECRET = 'test-secret-discovery';

describe('Lot 8 — routes de découverte (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const discovery = { search: jest.fn().mockResolvedValue({ items: [] }) };
  const favorites = {
    ids: jest.fn().mockResolvedValue({ events: [] }),
    setEvent: jest.fn().mockResolvedValue({ favorite: true }),
    followers: jest.fn().mockResolvedValue({ followers: 3, following: false }),
  };
  const me = { places: jest.fn().mockResolvedValue([]) };
  const calendar = {
    ics: jest.fn().mockResolvedValue('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'),
  };
  const media = {
    content: jest.fn().mockResolvedValue({
      stream: Readable.from([Buffer.from('RIFF')]),
      cacheControl: 'public, max-age=3600',
    }),
  };
  const as = (userId: number) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role: user_role.volunteer })}`,
  });

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [DiscoveryController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: DiscoveryService, useValue: discovery },
        { provide: HomeService, useValue: {} },
        { provide: GeoService, useValue: {} },
        { provide: FavoritesService, useValue: favorites },
        { provide: SavedSearchService, useValue: {} },
        { provide: MeService, useValue: me },
        { provide: EngagementCalendarService, useValue: calendar },
        { provide: EventMediaService, useValue: media },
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

  it('recherche publique : visiteur accepté, compte transmis seulement s’il est connecté', async () => {
    await request(app.getHttpServer())
      .get('/discovery/search?q=fete&types=Sport,Culture')
      .expect(200);
    expect(discovery.search).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'fete', types: 'Sport,Culture' }),
      null,
    );
    await request(app.getHttpServer())
      .get('/discovery/search')
      .set(as(7))
      .expect(200);
    expect(discovery.search).toHaveBeenLastCalledWith(expect.anything(), 7);
  });

  it.each([
    ['get', '/favorites/ids'],
    ['put', '/favorites/events/1'],
    ['put', '/club/1/follow'],
    ['get', '/me/places'],
    ['get', '/me/search-history'],
    ['get', '/saved-searches'],
    ['get', '/engagements/calendar.ics'],
    ['post', '/event/1/media'],
    ['delete', '/media/1'],
  ] as const)('%s %s : connexion exigée', async (method, url) => {
    await request(app.getHttpServer())[method](url).expect(401);
  });

  it('données privées : identifiant du jeton, jamais d’un paramètre', async () => {
    await request(app.getHttpServer())
      .get('/me/places?userId=99')
      .set(as(5))
      .expect(200);
    expect(me.places).toHaveBeenLastCalledWith(5);
    await request(app.getHttpServer())
      .put('/favorites/events/12')
      .set(as(5))
      .expect(200);
    expect(favorites.setEvent).toHaveBeenLastCalledWith(5, 12, true);
  });

  it('compteur d’abonnés public ; ICS téléchargeable ; image avec en-têtes de sécurité', async () => {
    await request(app.getHttpServer())
      .get('/club/3/followers')
      .expect(200, { followers: 3, following: false });
    const ics = await request(app.getHttpServer())
      .get('/engagements/calendar.ics')
      .set(as(5))
      .expect(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.headers['cache-control']).toBe('private, no-store');
    const img = await request(app.getHttpServer())
      .get('/media/4/w/800')
      .expect(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(media.content).toHaveBeenLastCalledWith(4, 800, undefined);
  });
});
