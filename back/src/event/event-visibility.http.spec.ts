/**
 * Visibilité des brouillons (status = draft) — tests HTTP.
 * Vrais AuthGuard/RolesGuard, EventController/EventService, TaskController et ResourceAccessService ;
 * seules la base (Prisma) et les dépendances annexes sont simulées.
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { user_role } from 'prisma/generated/prisma/enums';
import { PrismaService } from 'prisma/prisma.service';
import { AuthGuard } from 'src/auth/guards/auth.guard';
import { SessionService } from 'src/auth/session.service';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { EventController } from './event.controller';
import { EventService } from './event.service';
import { DomainService } from 'src/domain/domain.service';
import { ClubService } from 'src/club/club.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import { TaskService } from 'src/task/task.service';
import { TaskController } from 'src/task/task.controller';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

const SECRET = 'test-secret-visibility';
const OWNER_ID = 1; // gère l'association 10
const OTHER_ORGANISATOR_ID = 2;
const VOLUNTEER_ID = 3;

const baseEvent = (id: number, published: boolean, ownerId: number | null) => ({
  id,
  name: `Événement ${id}`,
  status: published ? 'published' : 'draft',
  organization_id: ownerId === null ? null : 10,
  organization:
    ownerId === null
      ? null
      : {
          user_id: ownerId,
          name: 'Club',
          status: 'active',
          organization_manager: [],
        },
  task: [],
  address: null,
  media_association: [],
  event_domain: [],
});

// 1 : publié — 2 : brouillon de l'association 10 — 3 : brouillon sans association
// 4 : publié, mais association suspendue
const EVENTS = {
  1: baseEvent(1, true, OWNER_ID),
  2: baseEvent(2, false, OWNER_ID),
  3: baseEvent(3, false, null),
  4: {
    ...baseEvent(4, true, OWNER_ID),
    organization: {
      user_id: OWNER_ID,
      name: 'Club',
      status: 'suspended',
      organization_manager: [],
    },
  },
};
// Tâche 100 → événement publié 1 ; tâche 200 → brouillon 2
const TASKS = { 100: { id: 100, event_id: 1 }, 200: { id: 200, event_id: 2 } };

describe('Visibilité des brouillons (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  const prisma = {
    event: {
      findUnique: jest.fn(({ where }) =>
        Promise.resolve(EVENTS[where.id] ?? null),
      ),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    organization: {
      findMany: jest.fn().mockResolvedValue([{ id: 10 }]),
    },
    event_status_history: { findMany: jest.fn().mockResolvedValue([]) },
    // Lot 8 : galerie publique de la fiche
    event_media: { findMany: jest.fn().mockResolvedValue([]) },
    task_assign: { count: jest.fn().mockResolvedValue(0) },
    user_apply_task: { count: jest.fn().mockResolvedValue(0) },
    assignment_reconfirmation: { count: jest.fn().mockResolvedValue(0) },
  };
  const taskService = {
    findOne: jest.fn((id: number) => Promise.resolve(TASKS[id] ?? null)),
    findAllTaskOneEvent: jest.fn().mockResolvedValue([{ id: 200 }]),
    findEventUserTask: jest.fn().mockResolvedValue([]),
  };
  const clubService = {
    findAllByOwner: jest.fn().mockResolvedValue([{ id: 10 }]),
  };

  const as = (userId: number, role: user_role) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role })}`,
  });
  const AUDIENCES_REFUSED: [string, () => Record<string, string>][] = [
    ['visiteur anonyme', () => ({})],
    ['bénévole', () => as(VOLUNTEER_ID, user_role.volunteer)],
    [
      'organisateur extérieur',
      () => as(OTHER_ORGANISATOR_ID, user_role.volunteer),
    ],
  ];

  beforeAll(async () => {
    process.env.SECRET_KEY = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET, global: true })],
      controllers: [EventController, TaskController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        // Sessions toujours actives ici : la révocation est testée dans session-revocation.http.spec.ts
        {
          provide: SessionService,
          useValue: {
            isActive: jest.fn().mockResolvedValue({ emailVerified: true }),
          },
        },
        { provide: APP_GUARD, useClass: RolesGuard },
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
        { provide: TaskService, useValue: taskService },
        { provide: ClubService, useValue: clubService },
        { provide: DomainService, useValue: {} },
        { provide: SkillCategoryService, useValue: {} },
        { provide: GeocodingService, useValue: {} },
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

  describe('GET /event/:id', () => {
    it.each(AUDIENCES_REFUSED)(
      'brouillon introuvable (404) pour un %s',
      async (_label, headers) => {
        await request(app.getHttpServer())
          .get('/event/2')
          .set(headers())
          .expect(404);
      },
    );

    it('brouillon sans association introuvable pour un organisateur', async () => {
      await request(app.getHttpServer())
        .get('/event/3')
        .set(as(OWNER_ID, user_role.volunteer))
        .expect(404);
    });

    it('brouillon visible par le gestionnaire de son association (édition)', async () => {
      const res = await request(app.getHttpServer())
        .get('/event/2')
        .set(as(OWNER_ID, user_role.volunteer))
        .expect(200);
      expect(res.body.id).toBe(2);
    });

    it('brouillon visible par un admin', async () => {
      await request(app.getHttpServer())
        .get('/event/2')
        .set(as(99, user_role.admin))
        .expect(200);
      await request(app.getHttpServer())
        .get('/event/3')
        .set(as(99, user_role.admin))
        .expect(200);
    });

    it.each(AUDIENCES_REFUSED)(
      'événement publié visible par un %s',
      async (_label, headers) => {
        await request(app.getHttpServer())
          .get('/event/1')
          .set(headers())
          .expect(200);
      },
    );

    it.each(AUDIENCES_REFUSED)(
      'événement publié d’une association suspendue introuvable (404) pour un %s',
      async (_label, headers) => {
        await request(app.getHttpServer())
          .get('/event/4')
          .set(headers())
          .expect(404);
      },
    );

    it('événement d’une association suspendue visible par son propriétaire et un admin', async () => {
      await request(app.getHttpServer())
        .get('/event/4')
        .set(as(OWNER_ID, user_role.volunteer))
        .expect(200);
      await request(app.getHttpServer())
        .get('/event/4')
        .set(as(99, user_role.admin))
        .expect(200);
    });

    it('la réponse ne contient pas la ligne gestionnaire interne', async () => {
      const res = await request(app.getHttpServer())
        .get('/event/1')
        .expect(200);
      expect(res.body.organization).not.toHaveProperty('organization_manager');
    });

    it('même réponse pour un brouillon et un événement inexistant', async () => {
      const draft = await request(app.getHttpServer()).get('/event/2');
      const missing = await request(app.getHttpServer()).get('/event/9999');
      expect(draft.status).toBe(404);
      expect(draft.body).toEqual(missing.body);
    });
  });

  describe('Listes publiques', () => {
    const whereClauses = () =>
      prisma.event.findMany.mock.calls.map(([args]) => args.where);

    it.each([
      ['GET /event?page=1', '/event?page=1'],
      ['GET /event/map', '/event/map'],
    ])(
      '%s ne retient que les événements publiés d’associations actives',
      async (_label, url) => {
        await request(app.getHttpServer()).get(url).expect(200);
        expect(whereClauses().length).toBeGreaterThan(0);
        whereClauses().forEach((where) => {
          expect(where.status).toEqual({ in: ['published', 'in_progress'] });
          // Association active, ou événement sans association (création admin)
          expect(where.AND).toEqual([
            {
              OR: [
                { organization_id: null },
                { organization: { status: 'active' } },
              ],
            },
          ]);
        });
      },
    );

    it.each(AUDIENCES_REFUSED.slice(0, 2))(
      'GET /event/homePage (%s) ne retient que les événements publiés',
      async (_label, headers) => {
        await request(app.getHttpServer())
          .get('/event/homePage')
          .set(headers())
          .expect(200);
        expect(whereClauses().length).toBeGreaterThan(0);
        // Jamais de brouillon, sauf la liste « Vos événements » restreinte aux associations gérées
        whereClauses().forEach((where) => {
          if (where.organization?.OR) return;
          expect(where.status.in).not.toContain('draft');
        });
      },
    );

    it('GET /event/homePage (membre d’association) : seuls les brouillons de ses associations sont inclus', async () => {
      await request(app.getHttpServer())
        .get('/event/homePage')
        .set(as(OWNER_ID, user_role.volunteer))
        .expect(200);
      const clauses = whereClauses();
      // Brouillons uniquement dans « Vos événements », restreint aux associations possédées OU gérées
      const managed = clauses.filter((where) => where.organization?.OR);
      expect(managed).toHaveLength(1);
      expect(managed[0].organization).toEqual({
        OR: [
          { user_id: OWNER_ID },
          { organization_manager: { some: { user_id: OWNER_ID } } },
        ],
      });
      clauses
        .filter((where) => !where.organization?.OR)
        .forEach((where) => expect(where.status.in).not.toContain('draft'));
    });
  });

  describe("Tâches d'un brouillon", () => {
    it.each(AUDIENCES_REFUSED.slice(1))(
      'GET /Task/event/:eventId introuvable pour un %s',
      async (_label, headers) => {
        await request(app.getHttpServer())
          .get('/Task/event/2')
          .set(headers())
          .expect(404);
        expect(taskService.findAllTaskOneEvent).not.toHaveBeenCalled();
      },
    );

    it.each(AUDIENCES_REFUSED.slice(1))(
      "GET /task/:id d'un brouillon introuvable pour un %s",
      async (_label, headers) => {
        await request(app.getHttpServer())
          .get('/task/200')
          .set(headers())
          .expect(404);
      },
    );

    it('GET /Task/event/:eventId refusé sans authentification', async () => {
      await request(app.getHttpServer()).get('/Task/event/2').expect(401);
    });

    it('le gestionnaire voit les tâches de son brouillon', async () => {
      await request(app.getHttpServer())
        .get('/Task/event/2')
        .set(as(OWNER_ID, user_role.volunteer))
        .expect(200);
      await request(app.getHttpServer())
        .get('/task/200')
        .set(as(OWNER_ID, user_role.volunteer))
        .expect(200);
    });

    it("les tâches d'un événement publié restent visibles", async () => {
      await request(app.getHttpServer())
        .get('/task/100')
        .set(as(VOLUNTEER_ID, user_role.volunteer))
        .expect(200);
      await request(app.getHttpServer())
        .get('/Task/event/1')
        .set(as(VOLUNTEER_ID, user_role.volunteer))
        .expect(200);
    });
  });
});
