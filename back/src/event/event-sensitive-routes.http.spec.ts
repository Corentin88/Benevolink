/**
 * Routes événementielles sensibles et validation des DTO imbriqués — tests HTTP.
 * Vrais AuthGuard/RolesGuard/ValidationPipe, EventController/EventService et ResourceAccessService ;
 * Prisma et services annexes simulés. Aucune écriture en base réelle.
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { SEAT_HOLDING } from 'src/task/task-view';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { user_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { SessionService } from 'src/auth/session.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { EventController } from './event.controller';
import { EventService } from './event.service';
import { DomainService } from 'src/domain/domain.service';
import { ClubService } from 'src/club/club.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { TaskService } from 'src/task/task.service';
import { UpdateClubDto } from 'src/club/dto/update-club.dto';
import { CreateTaskDto } from 'src/task/dto/create-task.dto';
import { UpdateSlotDto } from 'src/task/dto/update-slot.dto';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

const SECRET = 'test-secret-event-sensitive';
const OWNER_ID = 1; // gère l'association 10, qui porte l'événement 5
const OTHER_ORGANISATOR_ID = 2;
const VOLUNTEER_ID = 3;
const ADMIN_ID = 4;

const validTask = () => ({
  name: 'Accueil',
  description: 'Accueil du public',
  type: 'during',
  skills: ['Premiers secours'],
  slots: [
    {
      start: '2030-01-01T08:00:00.000Z',
      end: '2030-01-01T12:00:00.000Z',
      capacity: 2,
    },
  ],
});

const validEvent = () => ({
  name: 'Tournoi',
  description: 'Tournoi annuel',
  organization_id: 10,
  StartDate: '2030-01-01T08:00:00.000Z',
  EndDate: '2030-01-01T18:00:00.000Z',
  address: {
    street: '1 rue du Stade',
    city: 'Nancy',
    postal_code: '54000',
    country: 'France',
  },
  Domain: ['Sport'],
});

/** Événement complet renvoyé par findUnique avec `include` (réponse de l'API). */
const fullEvent = (id: number) => ({
  id,
  name: 'Tournoi',
  status: 'published',
  organization_id: 10,
  organization: {
    user_id: OWNER_ID,
    name: 'Club',
    status: 'active',
    organization_manager: [],
  },
  task: [],
  address: null,
  media_association: [],
  event_domain: [],
});

describe('Routes événementielles sensibles (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  const prisma = {
    event: {
      findUnique: jest.fn(({ where, include }) =>
        Promise.resolve(
          ![5, 6].includes(where.id)
            ? null
            : include
              ? fullEvent(where.id)
              : {
                  id: where.id,
                  organization_id: 10,
                  organization: { user_id: OWNER_ID },
                },
        ),
      ),
      // Événement 5 : publié, sans inscription
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        status: 'published',
        address_id: 1,
        _count: { status_history: 1 },
        task: [],
      }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 6 }),
      update: jest.fn(),
      delete: jest.fn(),
    },
    event_status_history: { findMany: jest.fn().mockResolvedValue([]) },
    // Lot 8 : galerie publique de la fiche
    event_media: { findMany: jest.fn().mockResolvedValue([]) },
    task_assign: { count: jest.fn().mockResolvedValue(0) },
    user_apply_task: { count: jest.fn().mockResolvedValue(0) },
    assignment_reconfirmation: { count: jest.fn().mockResolvedValue(0) },
    $transaction: jest.fn(),
    organization: {
      // Association 10 : active (gérée par OWNER) — association 11 : suspendue (gérée par OWNER)
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(
          where.id === 10
            ? { id: 10, user_id: OWNER_ID, status: 'active' }
            : where.id === 11
              ? { id: 11, user_id: OWNER_ID, status: 'suspended' }
              : null,
        ),
      ),
    },
  };
  const services = {
    domain: { findOne: jest.fn().mockResolvedValue({}) },
    category: { findOne: jest.fn().mockResolvedValue({}) },
    geocoding: {
      geocodeAddress: jest
        .fn()
        .mockResolvedValue({ latitude: 48.69, longitude: 6.18 }),
    },
    club: {
      findOne: jest.fn().mockResolvedValue({ name: 'Club' }),
      findAllByOwner: jest.fn().mockResolvedValue([]),
    },
  };

  const as = (userId: number, role: user_role) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role })}`,
  });
  const owner = () => as(OWNER_ID, user_role.volunteer);

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [EventController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        EventService,
        RewardSyncService,
        ResourceAccessService,
        {
          provide: KarmaService,
          useValue: {
            requestOrganizationSync: jest.fn(),
            processOrganizationSyncSafely: jest.fn(),
          },
        },
        {
          provide: BadgeService,
          useValue: { processEventSyncSafely: jest.fn() },
        },
        {
          provide: ReviewService,
          useValue: { openForEventSafely: jest.fn() },
        },
        { provide: PrismaService, useValue: prisma },
        {
          provide: TaskService,
          useValue: { findAllTaskOneEvent: jest.fn().mockResolvedValue([]) },
        },
        { provide: ClubService, useValue: services.club },
        { provide: DomainService, useValue: services.domain },
        { provide: SkillCategoryService, useValue: services.category },
        { provide: GeocodingService, useValue: services.geocoding },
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

  describe('DELETE /event/:id', () => {
    it('401 sans jeton', async () => {
      await request(app.getHttpServer()).delete('/event/5').expect(401);
      expect(prisma.event.findUnique).not.toHaveBeenCalled();
    });

    it('403 pour un bénévole qui ne gère pas l’association', async () => {
      await request(app.getHttpServer())
        .delete('/event/5')
        .set(as(VOLUNTEER_ID, user_role.volunteer))
        .expect(403);
    });

    it('403 pour un organisateur qui ne gère pas l’association', async () => {
      await request(app.getHttpServer())
        .delete('/event/5')
        .set(as(OTHER_ORGANISATOR_ID, user_role.volunteer))
        .expect(403);
    });

    it('404 pour un événement inexistant', async () => {
      await request(app.getHttpServer())
        .delete('/event/999')
        .set(owner())
        .expect(404);
    });

    it('400 pour un identifiant non numérique', async () => {
      await request(app.getHttpServer())
        .delete('/event/abc')
        .set(owner())
        .expect(400);
    });

    it.each([
      ['gestionnaire', () => owner()],
      ['admin', () => as(ADMIN_ID, user_role.admin)],
    ])(
      '%s autorisé, mais un événement publié ne se supprime pas (409) et aucune écriture',
      async (_label, headers) => {
        await request(app.getHttpServer())
          .delete('/event/5')
          .set(headers())
          .expect(409);
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(prisma.event.delete).not.toHaveBeenCalled();
        expect(prisma.event.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('POST /event — DTO imbriqués', () => {
    it('création valide acceptée (gestionnaire de l’association)', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send(validEvent())
        .expect(201);
      expect(prisma.event.create).toHaveBeenCalled();
    });

    it('les tâches ne sont plus imbriquées dans l’événement (routes dédiées) → 400', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send({ ...validEvent(), Tasks: [validTask()] })
        .expect(400);
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it('adresse avec relation imbriquée → 400', async () => {
      const body: any = validEvent();
      body.address = { ...body.address, organization: { connect: { id: 1 } } };
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send(body)
        .expect(400);
    });

    it('lot 8 : images par URL refusées (400), aucun média écrit', async () => {
      const body: any = validEvent();
      body.Images = [{ title: 'Affiche', url: 'https://example.org/a.png' }];
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send(body)
        .expect(400);
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it('lot 8 : création sans image externe (galerie analysée seulement)', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send(validEvent())
        .expect(201);
      const { data } = prisma.event.create.mock.calls[0][0];
      expect(data.media_association).toBeUndefined();
    });

    it('association suspendue → 409 (aucun événement créé)', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send({ ...validEvent(), organization_id: 11 })
        .expect(409);
      expect(prisma.event.create).not.toHaveBeenCalled();
    });

    it('association d’un autre organisateur → 403', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(as(OTHER_ORGANISATOR_ID, user_role.volunteer))
        .send(validEvent())
        .expect(403);
      expect(prisma.event.create).not.toHaveBeenCalled();
    });
  });

  describe('Cycle de vie : jamais de publication implicite (BL-EVT-02)', () => {
    it('la création enregistre toujours un brouillon', async () => {
      await request(app.getHttpServer())
        .post('/event')
        .set(owner())
        .send(validEvent())
        .expect(201);
      expect(prisma.event.create.mock.calls[0][0].data.status).toBe('draft');
    });

    it.each([
      ['POST /event', 'post', '/event', { ...validEvent(), isPublish: true }],
      [
        'POST /event (statut)',
        'post',
        '/event',
        { ...validEvent(), status: 'published' },
      ],
      [
        'PATCH /event/:id (statut)',
        'patch',
        '/event/5',
        { status: 'published' },
      ],
    ])('%s : champ de statut refusé (400)', async (_l, method, url, body) => {
      await request(app.getHttpServer())
        [method as 'post'](url)
        .set(owner())
        .send(body)
        .expect(400);
      expect(prisma.event.create).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each(['publish', 'close'])(
      'POST /event/:id/%s refusé (403) à un organisateur extérieur',
      async (action) => {
        await request(app.getHttpServer())
          .post(`/event/5/${action}`)
          .set(as(OTHER_ORGANISATOR_ID, user_role.volunteer))
          .expect(403);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it('POST /event/:id/cancel exige un motif (400)', async () => {
      await request(app.getHttpServer())
        .post('/event/5/cancel')
        .set(owner())
        .send({ reason: ' ' })
        .expect(400);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('GET /event/managed exige une authentification (401)', async () => {
      await request(app.getHttpServer()).get('/event/managed').expect(401);
    });
  });

  describe('PATCH /event/:id', () => {
    it('403 pour un organisateur qui ne gère pas l’association', async () => {
      await request(app.getHttpServer())
        .patch('/event/5')
        .set(as(OTHER_ORGANISATOR_ID, user_role.volunteer))
        .send({ name: 'Nouveau titre' })
        .expect(403);
      expect(prisma.event.update).not.toHaveBeenCalled();
    });

    it('403 pour un bénévole qui ne gère pas l’association', async () => {
      await request(app.getHttpServer())
        .patch('/event/5')
        .set(as(VOLUNTEER_ID, user_role.volunteer))
        .send({ name: 'Nouveau titre' })
        .expect(403);
    });
  });

  describe('confidentialité des réponses publiques', () => {
    it.each(['/event/map', '/event?page=1', '/event/homePage'])(
      'GET %s ne charge que le nombre d’inscrits, pas la liste des bénévoles',
      async (url) => {
        await request(app.getHttpServer()).get(url).expect(200);
        for (const [args] of prisma.event.findMany.mock.calls) {
          const taskInclude = args.include.task.include;
          expect(taskInclude.task_assign).toBeUndefined();
          // Compteur seulement, limité aux affectations qui occupent une place
          expect(Object.keys(taskInclude._count.select)).toEqual([
            'task_assign',
          ]);
          expect(taskInclude._count.select.task_assign).toEqual({
            where: SEAT_HOLDING,
          });
        }
      },
    );
  });
});

describe('DTO imbriqués (validation directe)', () => {
  const check = async (cls: any, plain: object) =>
    validate(plainToInstance(cls, plain), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  describe('UpdateClubDto.address', () => {
    it('adresse renvoyée par le frontend (avec id) acceptée', async () => {
      const errors = await check(UpdateClubDto, {
        address: {
          id: 3,
          num: null,
          street: '1 rue',
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
        },
      });
      expect(errors).toHaveLength(0);
    });

    it('relation imbriquée dans l’adresse refusée', async () => {
      const errors = await check(UpdateClubDto, {
        address: { city: 'Nancy', profil: { connect: { id: 1 } } },
      });
      expect(errors).not.toHaveLength(0);
    });

    it('type invalide dans l’adresse refusé', async () => {
      const errors = await check(UpdateClubDto, { address: { city: 42 } });
      expect(errors).not.toHaveLength(0);
    });
  });

  describe('CreateTaskDto / UpdateSlotDto', () => {
    it('tâche valide avec créneaux acceptée', async () => {
      expect(await check(CreateTaskDto, validTask())).toHaveLength(0);
    });

    it.each([
      [
        'écriture imbriquée task_assign',
        { task_assign: { create: [{ user_id: 99 }] } },
      ],
      ['rattachement direct à un événement', { event_id: 1 }],
      ['suivi de tâche', { task_tracking: { create: [] } }],
      ['statut fourni par le client', { status: 'done' }],
      ['ancien format de créneaux', { slot_task: [] }],
    ])('champ interne (%s) refusé', async (_label, extra) => {
      expect(
        await check(CreateTaskDto, { ...validTask(), ...extra }),
      ).not.toHaveLength(0);
    });

    it.each([
      ['nom manquant', { name: undefined }],
      ['type inconnu', { type: 'pendant' }],
      ['aucun créneau', { slots: [] }],
      ['catégorie non textuelle', { skill_category: [{ connect: { id: 1 } }] }],
      [
        'capacité nulle',
        {
          slots: [
            {
              start: '2030-01-01T08:00:00Z',
              end: '2030-01-01T09:00:00Z',
              capacity: 0,
            },
          ],
        },
      ],
      [
        'date invalide',
        {
          slots: [
            { start: 'pas-une-date', end: '2030-01-01T09:00:00Z', capacity: 1 },
          ],
        },
      ],
      [
        'affectation imbriquée dans un créneau',
        {
          slots: [
            {
              start: '2030-01-01T08:00:00Z',
              end: '2030-01-01T09:00:00Z',
              capacity: 1,
              task_assign: { create: [] },
            },
          ],
        },
      ],
    ])('tâche invalide (%s) refusée', async (_label, override) => {
      expect(
        await check(CreateTaskDto, { ...validTask(), ...override }),
      ).not.toHaveLength(0);
    });

    it('créneau : version obligatoire, statut « cancelled » non modifiable à la main', async () => {
      expect(await check(UpdateSlotDto, { capacity: 3 })).not.toHaveLength(0);
      expect(
        await check(UpdateSlotDto, { status: 'cancelled', version: 0 }),
      ).not.toHaveLength(0);
      expect(
        await check(UpdateSlotDto, { status: 'closed', version: 0 }),
      ).toHaveLength(0);
    });
  });
});
