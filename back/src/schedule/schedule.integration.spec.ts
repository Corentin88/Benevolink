/**
 * Jalon 3c — reports, reconfirmations, annulations : droits, classification, conservation des
 * engagements, chevauchements, capacité, concurrence, expiration sans réponse.
 * Base benevolink_test, vrais services et Prisma (notifications simulées).
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  reconfirmation_status,
  task_slot_status,
  task_type,
  user_apply_task_state,
  user_role,
} from 'prisma/generated/prisma/enums';
import { TaskService } from 'src/task/task.service';
import { EventService } from 'src/event/event.service';
import { DomainService } from 'src/domain/domain.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import type { CreateTaskDto } from 'src/task/dto/create-task.dto';
import { ScheduleService } from './schedule.service';
import { ReconfirmationService } from './reconfirmation.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.3c.${SUFFIX}@test.fr`;
const DAY = 86_400_000;
let BASE = 0;
/** Instant à J+d, heure h, arrondi à la seconde. */
const at = (d: number, h = 0) =>
  new Date(Math.floor((BASE + d * DAY + h * 3_600_000) / 1000) * 1000);
const sec = (d: Date | null | undefined) =>
  d ? Math.floor(d.getTime() / 1000) : null;
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const REASON = 'Météo défavorable';

jest.setTimeout(30_000);

describe('Reports et reconfirmations (intégration)', () => {
  let prisma: PrismaService;
  let tasks: TaskService;
  let events: EventService;
  let schedule: ScheduleService;
  let reconf: ReconfirmationService;
  let orgId: number;
  const users: Record<
    'owner' | 'manager' | 'outsider' | 'v1' | 'v2' | 'v3',
    AuthUser
  > = {} as never;

  const outboxCount = (userId: number) =>
    prisma.email_outbox.count({ where: { notification: { user_id: userId } } });

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.3c.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const evts = await prisma.event.findMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
      select: { id: true, address_id: true },
    });
    const eventIds = evts.map((e) => e.id);
    const taskWhere = { task: { event_id: { in: eventIds } } };
    await prisma.assignment_reconfirmation.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.schedule_change.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({
      where: { task: { event_id: { in: eventIds } } },
    });
    await prisma.task.deleteMany({ where: { event_id: { in: eventIds } } });
    await prisma.event_domain.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.organization_manager.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.address.deleteMany({
      where: {
        id: {
          in: [
            ...new Set([
              ...orgs.map((o) => o.address_id),
              ...evts.map((e) => e.address_id),
            ]),
          ],
        },
      },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  const taskDto = (overrides: Partial<CreateTaskDto> = {}): CreateTaskDto => ({
    name: 'Bar',
    description: 'Tenue du bar',
    type: task_type.during,
    // Lot 6b : catégorie de mission (obligatoire hors brouillon et à la publication)
    category: 'Autre',
    slots: [
      { start: at(10, 10), end: at(10, 14), capacity: 3 },
      { start: at(11, 10), end: at(11, 14), capacity: 2 },
    ],
    ...overrides,
  });

  /** Événement publié J+10 8 h → J+11 22 h, deux tâches à deux créneaux chacune. */
  const setup = async () => {
    const event = await events.create(
      {
        name: 'Festival 3c',
        description: 'Deux jours de festival',
        organization_id: orgId,
        StartDate: at(10, 8),
        EndDate: at(11, 22),
        address: {
          street: '1 rue du Parc',
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
        },
      },
      users.owner,
    );
    const bar = await tasks.createTask(event.id, taskDto(), users.owner);
    const accueil = await tasks.createTask(
      event.id,
      taskDto({
        name: 'Accueil',
        slots: [
          { start: at(10, 15), end: at(10, 18), capacity: 2 },
          { start: at(11, 15), end: at(11, 18), capacity: 2 },
        ],
      }),
      users.owner,
    );
    await events.publish(event.id, users.owner);
    return {
      eventId: event.id,
      bar: { id: bar.id, slots: bar.slots.map((s) => s.id) },
      accueil: { id: accueil.id, slots: accueil.slots.map((s) => s.id) },
    };
  };

  const assign = (taskId: number, slotId: number, user: AuthUser) =>
    prisma.task_assign.create({
      data: {
        task_id: taskId,
        slot_id: slotId,
        user_id: user.userId,
        slot_task: [],
      },
    });

  const versionOf = async (slotId: number) =>
    (await prisma.task_slot.findUniqueOrThrow({ where: { id: slotId } }))
      .version;

  const move = async (
    slotId: number,
    start: Date,
    end: Date,
    extra: { dryRun?: boolean; user?: AuthUser } = {},
  ) =>
    schedule.rescheduleSlot(
      slotId,
      {
        start,
        end,
        reason: REASON,
        version: await versionOf(slotId),
        dryRun: extra.dryRun,
      },
      extra.user ?? users.owner,
    );

  const pendingOf = (assignmentId: number) =>
    prisma.assignment_reconfirmation.findFirstOrThrow({
      where: {
        assignment_id: assignmentId,
        status: reconfirmation_status.pending,
      },
    });

  const statusOf = async (assignmentId: number) =>
    (
      await prisma.task_assign.findUniqueOrThrow({
        where: { id: assignmentId },
      })
    ).status;

  beforeAll(async () => {
    BASE = Math.floor(Date.now() / DAY) * DAY;
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaskService,
        EventService,
        RewardSyncService,
        ScheduleService,
        ReconfirmationService,
        ResourceAccessService,
        KarmaService,
        BadgeService,
        ReviewService,
        PrismaService,
        DomainService,
        SkillCategoryService,
        {
          provide: GeocodingService,
          useValue: {
            geocodeAddress: jest
              .fn()
              .mockResolvedValue({ latitude: 48.69, longitude: 6.18 }),
          },
        },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    // Lot 6b : catégorie de mission du catalogue utilisée par les tâches de test
    await prisma.skill_category.upsert({
      where: { name: 'Autre' },
      update: { archived_at: null },
      create: { name: 'Autre' },
    });
    tasks = moduleRef.get(TaskService);
    events = moduleRef.get(EventService);
    schedule = moduleRef.get(ScheduleService);
    reconf = moduleRef.get(ReconfirmationService);
    await purge();
    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
    for (const name of ['owner', 'manager', 'outsider', 'v1', 'v2', 'v3']) {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role: user_role.volunteer,
          email_verified_at: new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = {
        userId: u.id,
        role: user_role.volunteer,
        emailVerified: true,
      };
    }
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 3c ${SUFFIX}`,
          description: 'Association de test 3c',
          user_id: users.owner.userId,
          address_id: address.id,
        },
      })
    ).id;
    await prisma.organization_manager.create({
      data: { organization_id: orgId, user_id: users.manager.userId },
    });
  });

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  // Isolation : les missions d'un test ne doivent pas créer de chevauchement dans le suivant
  beforeEach(async () => {
    jest.clearAllMocks();
    await prisma.task_assign.updateMany({
      where: { user_id: { in: Object.values(users).map((u) => u.userId) } },
      data: { status: assignment_status.cancelled },
    });
  });

  describe('nouveaux horaires d’un créneau occupé', () => {
    it('droits : seule l’équipe de l’association modifie ; l’aperçu n’écrit rien', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await expect(
        move(bar.slots[0], at(10, 11), at(10, 15), { user: users.outsider }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        move(bar.slots[0], at(10, 11), at(10, 15), { user: users.v1 }),
      ).rejects.toThrow(ForbiddenException);

      const preview = await move(bar.slots[0], at(10, 11), at(10, 15), {
        dryRun: true,
        user: users.manager,
      });
      expect(preview.dryRun).toBe(true);
      expect(preview.classification).toBe('important');
      expect(preview.affected).toHaveLength(1);
      expect(preview.affected[0].name).toBe('v1 Test');
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: bar.slots[0] },
      });
      expect(sec(slot.start)).toBe(sec(at(10, 10)));
      expect(await statusOf(a.id)).toBe(assignment_status.active);
      expect(
        await prisma.schedule_change.count({ where: { slot_id: slot.id } }),
      ).toBe(0);
    });

    it('PATCH reste refusé pour un créneau occupé (passage obligé par la reconfirmation)', async () => {
      const { bar } = await setup();
      await assign(bar.id, bar.slots[0], users.v1);
      const err = await tasks
        .updateSlot(
          bar.slots[0],
          {
            start: at(10, 11),
            end: at(10, 15),
            version: await versionOf(bar.slots[0]),
          },
          users.owner,
        )
        .catch((e) => e);
      expect(codeOf(err)).toBe('RECONFIRMATION_REQUIRED');
    });

    it('changement important : affectation conservée en attente, ancien horaire mémorisé, historique', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      const mailsBefore = await outboxCount(users.v1.userId);
      const impact = await move(bar.slots[0], at(10, 11), at(10, 15));
      expect(impact.classification).toBe('important');
      expect(impact.assignments).toBe(1);
      // Lot 5b : un e-mail de reconfirmation en attente, écrit avec la notification
      expect(await outboxCount(users.v1.userId)).toBe(mailsBefore + 1);

      expect(await statusOf(a.id)).toBe(assignment_status.change_pending);
      const r = await pendingOf(a.id);
      expect(sec(r.previous_start)).toBe(sec(at(10, 10)));
      expect(sec(r.proposed_start)).toBe(sec(at(10, 11)));
      expect(sec(r.respond_before)).toBe(sec(at(10, 11)));
      const change = await prisma.schedule_change.findFirstOrThrow({
        where: { slot_id: bar.slots[0] },
      });
      expect(change.requires_reconfirmation).toBe(true);
      expect(change.reason).toBe(REASON);
      expect(sec(change.old_start)).toBe(sec(at(10, 10)));

      // La place reste occupée : capacité non réductible sous l'engagement en attente
      const t = await prisma.task.findUniqueOrThrow({ where: { id: bar.id } });
      const presented = (await tasks.findAllTaskOneEvent(t.event_id)).find(
        (x) => x.id === bar.id,
      )!;
      expect(presented.slots[0].assigned).toBe(1);

      // Vue organisateur
      const view = await schedule.eventReconfirmations(
        t.event_id,
        users.manager,
      );
      expect(view.summary.pending).toBe(1);
      expect(view.items[0].volunteer.name).toBe('v1 Test');
      await expect(
        schedule.eventReconfirmations(t.event_id, users.v1),
      ).rejects.toThrow(ForbiddenException);
    });

    it('changement mineur (aucun engagement) : appliqué et historisé sans reconfirmation', async () => {
      const { bar } = await setup();
      const impact = await move(bar.slots[1], at(11, 12), at(11, 16));
      expect(impact.classification).toBe('minor');
      expect(impact.affected).toHaveLength(0);
      expect(
        await prisma.schedule_change.count({
          where: { slot_id: bar.slots[1], requires_reconfirmation: false },
        }),
      ).toBe(1);
    });

    it('interdits : créneau hors période, créneau annulé, version périmée', async () => {
      const { bar } = await setup();
      await expect(move(bar.slots[0], at(12, 10), at(12, 12))).rejects.toThrow(
        BadRequestException,
      );
      const err = await schedule
        .rescheduleSlot(
          bar.slots[0],
          { start: at(10, 11), end: at(10, 12), reason: REASON, version: 999 },
          users.owner,
        )
        .catch((e) => e);
      expect(codeOf(err)).toBe('STALE_VERSION');
    });

    it('changements successifs : demande remplacée, horaire accepté conservé ; retour à l’horaire accepté sans nouvelle demande', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const first = await pendingOf(a.id);
      await move(bar.slots[0], at(10, 12), at(10, 16));
      const second = await pendingOf(a.id);
      expect(
        (
          await prisma.assignment_reconfirmation.findUniqueOrThrow({
            where: { id: first.id },
          })
        ).status,
      ).toBe(reconfirmation_status.superseded);
      expect(sec(second.previous_start)).toBe(sec(at(10, 10)));
      await expect(reconf.accept(first.id, users.v1)).rejects.toThrow(
        ConflictException,
      );

      await move(bar.slots[0], at(10, 10), at(10, 14));
      expect(await statusOf(a.id)).toBe(assignment_status.active);
      expect(
        await prisma.assignment_reconfirmation.count({
          where: { assignment_id: a.id, status: reconfirmation_status.pending },
        }),
      ).toBe(0);
    });
  });

  describe('réponses du bénévole', () => {
    it('accepter : affectation active ; idempotent ; seul le bénévole concerné peut répondre', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const r = await pendingOf(a.id);
      await expect(reconf.accept(r.id, users.v2)).rejects.toThrow(
        NotFoundException,
      );
      await expect(reconf.accept(r.id, users.owner)).rejects.toThrow(
        NotFoundException,
      );
      const accepted = await reconf.accept(r.id, users.v1);
      expect(accepted.status).toBe(reconfirmation_status.accepted);
      expect(await statusOf(a.id)).toBe(assignment_status.active);
      await reconf.accept(r.id, users.v1); // idempotent
      const err = await reconf
        .refuse(r.id, undefined, users.v1)
        .catch((e) => e);
      expect(codeOf(err)).toBe('RECONFIRMATION_CLOSED');
      const mine = await reconf.mine(users.v1);
      expect(mine.find((m) => m.id === r.id)?.status).toBe('accepted');
    });

    it('refuser : affectation annulée avec motif, place libérée, refus visible de l’organisateur', async () => {
      const { eventId, bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const r = await pendingOf(a.id);
      await reconf.refuse(r.id, 'Indisponible à cette heure', users.v1);
      const row = await prisma.task_assign.findUniqueOrThrow({
        where: { id: a.id },
      });
      expect(row.status).toBe(assignment_status.cancelled);
      expect(row.cancel_reason).toContain('refusé');
      const presented = (await tasks.findAllTaskOneEvent(eventId)).find(
        (x) => x.id === bar.id,
      )!;
      expect(presented.slots[0].assigned).toBe(0);
      const view = await schedule.eventReconfirmations(eventId, users.owner);
      expect(view.items[0].status).toBe('refused');
      expect(view.items[0].note).toBe('Indisponible à cette heure');
    });

    it('chevauchement : acceptation refusée si une autre mission confirmée se superpose (tous événements)', async () => {
      const first = await setup();
      const other = await setup();
      const a = await assign(first.bar.id, first.bar.slots[0], users.v2);
      // Mission confirmée sur un autre événement, J+10 15 h → 18 h
      await assign(other.accueil.id, other.accueil.slots[0], users.v2);
      await move(first.bar.slots[0], at(10, 14), at(10, 17));
      const r = await pendingOf(a.id);
      const mine = await reconf.mine(users.v2);
      expect(mine.find((m) => m.id === r.id)?.conflict).toBe(true);
      const err = await reconf.accept(r.id, users.v2).catch((e) => e);
      expect(codeOf(err)).toBe('SCHEDULE_OVERLAP');
      expect(await statusOf(a.id)).toBe(assignment_status.change_pending);
    });

    it('concurrence : deux acceptations simultanées de créneaux incompatibles → une seule réussit', async () => {
      const { bar, accueil } = await setup();
      const a1 = await assign(bar.id, bar.slots[1], users.v3);
      const a2 = await assign(accueil.id, accueil.slots[1], users.v3);
      await move(bar.slots[1], at(11, 15), at(11, 18));
      await move(accueil.slots[1], at(11, 16), at(11, 19));
      const [r1, r2] = [await pendingOf(a1.id), await pendingOf(a2.id)];
      const results = await Promise.allSettled([
        reconf.accept(r1.id, users.v3),
        reconf.accept(r2.id, users.v3),
      ]);
      const ok = results.filter((x) => x.status === 'fulfilled');
      const ko = results.filter((x) => x.status === 'rejected');
      expect(ok).toHaveLength(1);
      expect(codeOf(ko[0].reason)).toBe('SCHEDULE_OVERLAP');
      const statuses = [await statusOf(a1.id), await statusOf(a2.id)].sort();
      expect(statuses).toEqual(
        [assignment_status.active, assignment_status.change_pending].sort(),
      );
    });

    it('concurrence organisateur / bénévole : jamais d’acceptation sur un horaire remplacé', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const r = await pendingOf(a.id);
      const settled = await Promise.allSettled([
        reconf.accept(r.id, users.v1),
        move(bar.slots[0], at(10, 12), at(10, 16)),
      ]);
      // Aucun interblocage : les deux opérations aboutissent, dans un ordre ou dans l'autre
      expect(settled.map((x) => x.status)).toEqual(['fulfilled', 'fulfilled']);
      // Dans tous les ordres : une seule demande en attente, sur le dernier horaire
      const pending = await prisma.assignment_reconfirmation.findMany({
        where: { assignment_id: a.id, status: reconfirmation_status.pending },
      });
      expect(pending).toHaveLength(1);
      expect(sec(pending[0].proposed_start)).toBe(sec(at(10, 12)));
      expect(await statusOf(a.id)).toBe(assignment_status.change_pending);
    });

    it('candidature en attente : reconfirmation demandée ; refus = candidature annulée', async () => {
      const { bar } = await setup();
      const app = await prisma.user_apply_task.create({
        data: {
          task_id: bar.id,
          slot_id: bar.slots[0],
          user_id: users.v2.userId,
          state: user_apply_task_state.in_progress,
          slot_task: [],
        },
      });
      const impact = await move(bar.slots[0], at(10, 11), at(10, 15));
      expect(impact.applications).toBe(1);
      const r = await prisma.assignment_reconfirmation.findFirstOrThrow({
        where: { application_id: app.id },
      });
      await reconf.refuse(r.id, undefined, users.v2);
      expect(
        (
          await prisma.user_apply_task.findUniqueOrThrow({
            where: { id: app.id },
          })
        ).state,
      ).toBe(user_apply_task_state.cancelled);
    });
  });

  describe('report d’un événement', () => {
    it('décale les créneaux, demande la reconfirmation des inscrits, historise événement et créneaux', async () => {
      const { eventId, bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      const dto = {
        start: at(10, 10),
        end: at(11, 24),
        reason: 'Report de deux heures',
      };
      const preview = await schedule.rescheduleEvent(
        eventId,
        { ...dto, dryRun: true },
        users.owner,
      );
      expect(preview.slots).toHaveLength(4);
      expect(
        (await prisma.event.findUniqueOrThrow({ where: { id: eventId } }))
          .start,
      ).toEqual(at(10, 8));

      const impact = await schedule.rescheduleEvent(eventId, dto, users.owner);
      expect(impact.assignments).toBe(1);
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: bar.slots[0] },
      });
      expect(sec(slot.start)).toBe(sec(at(10, 12)));
      expect(await statusOf(a.id)).toBe(assignment_status.change_pending);
      const history = await schedule.eventHistory(eventId, users.manager);
      expect(
        history.scheduleChanges.filter((c) => c.scope === 'event'),
      ).toHaveLength(1);
      expect(
        history.scheduleChanges.filter((c) => c.scope === 'slot'),
      ).toHaveLength(4);
      await expect(schedule.eventHistory(eventId, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      const task = await prisma.task.findUniqueOrThrow({
        where: { id: bar.id },
      });
      expect(sec(task.start)).toBe(sec(at(10, 12)));
    });

    it('interdits : créneaux hors période, événement en cours ; rien n’est muté', async () => {
      const { eventId } = await setup();
      const err = await schedule
        .rescheduleEvent(
          eventId,
          { start: at(10, 8), end: at(10, 12), reason: REASON },
          users.owner,
        )
        .catch((e) => e);
      expect(codeOf(err)).toBe('EVENT_NOT_PUBLISHABLE');
      expect(
        await prisma.schedule_change.count({ where: { event_id: eventId } }),
      ).toBe(0);
      await prisma.event.update({
        where: { id: eventId },
        data: { status: 'in_progress' },
      });
      const locked = await schedule
        .rescheduleEvent(
          eventId,
          { start: at(12, 8), end: at(13, 22), reason: REASON },
          users.owner,
        )
        .catch((e) => e);
      expect(codeOf(locked)).toBe('EVENT_DATES_LOCKED');
    });
  });

  describe('annulations et expiration', () => {
    it('annulation d’un événement en cours : créneau terminé et sa mission conservés, missions à venir annulées', async () => {
      const { eventId, bar } = await setup();
      const past = await prisma.task_slot.create({
        data: {
          task_id: bar.id,
          start: at(-1, 10),
          end: at(-1, 12),
          capacity: 2,
        },
      });
      const done = await assign(bar.id, past.id, users.v1);
      const future = await assign(bar.id, bar.slots[0], users.v2);
      await prisma.event.update({
        where: { id: eventId },
        data: { status: 'in_progress' },
      });
      const result = await events.cancel(eventId, 'Alerte météo', users.owner);
      expect(result.cancelledAssignments).toBe(1);
      expect(await statusOf(done.id)).toBe(assignment_status.active);
      expect(
        (await prisma.task_slot.findUniqueOrThrow({ where: { id: past.id } }))
          .status,
      ).toBe(task_slot_status.open);
      expect(await statusOf(future.id)).toBe(assignment_status.cancelled);
    });

    it('missions du bénévole sur un événement : ses créneaux non annulés et leur statut', async () => {
      const { eventId, bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v2);
      const gone = await assign(bar.id, bar.slots[1], users.v2);
      await prisma.task_assign.update({
        where: { id: gone.id },
        data: { status: assignment_status.cancelled },
      });
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const mine = await tasks.findEventUserTask(users.v2.userId, eventId);
      expect(mine).toHaveLength(1);
      expect(mine[0].myAssignments).toEqual([
        expect.objectContaining({
          id: a.id,
          status: assignment_status.change_pending,
        }),
      ]);
      expect(await tasks.findEventUserTask(users.v3.userId, eventId)).toEqual(
        [],
      );
    });

    it('annulation d’un créneau : engagements et demandes annulés, lignes conservées ; dernier créneau protégé', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const r = await pendingOf(a.id);
      const bonus = await prisma.karma_event.create({
        data: {
          user_id: users.v1.userId,
          kind: 'late_replacement',
          slot_id: bar.slots[0],
          assignment_id: a.id,
        },
      });
      const impact = await schedule.cancelSlot(
        bar.slots[0],
        { reason: REASON, version: await versionOf(bar.slots[0]) },
        users.owner,
      );
      expect(impact.assignments).toBe(1);
      expect(
        await prisma.email_outbox.count({
          where: {
            notification: {
              user_id: users.v1.userId,
              kind: 'engagement_cancelled',
              resource_id: bar.slots[0],
            },
          },
        }),
      ).toBe(1);
      expect(await statusOf(a.id)).toBe(assignment_status.cancelled);
      expect(
        (
          await prisma.assignment_reconfirmation.findUniqueOrThrow({
            where: { id: r.id },
          })
        ).status,
      ).toBe(reconfirmation_status.cancelled);
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: bar.slots[0] },
      });
      expect(slot.status).toBe(task_slot_status.cancelled);
      // Remplacement tardif non effectué : bonus écarté, jamais laissé en attente
      expect(
        (
          await prisma.karma_event.findUniqueOrThrow({
            where: { id: bonus.id },
          })
        ).status,
      ).toBe('dismissed');
      const last = await schedule
        .cancelSlot(
          bar.slots[1],
          { reason: REASON, version: await versionOf(bar.slots[1]) },
          users.owner,
        )
        .catch((e) => e);
      expect(codeOf(last)).toBe('LAST_SLOT');
    });

    it('annulation de l’événement : affectations et reconfirmations en attente annulées, conservées', async () => {
      const { eventId, bar } = await setup();
      const a = await assign(bar.id, bar.slots[0], users.v1);
      await move(bar.slots[0], at(10, 11), at(10, 15));
      const r = await pendingOf(a.id);
      const result = await events.cancel(
        eventId,
        'Arrêté préfectoral',
        users.owner,
      );
      expect(result.cancelledAssignments).toBe(1);
      expect(result.cancelledReconfirmations).toBe(1);
      expect(await statusOf(a.id)).toBe(assignment_status.cancelled);
      expect(
        (
          await prisma.assignment_reconfirmation.findUniqueOrThrow({
            where: { id: r.id },
          })
        ).status,
      ).toBe(reconfirmation_status.cancelled);
      await expect(reconf.accept(r.id, users.v1)).rejects.toThrow(
        ConflictException,
      );
    });

    it('sans réponse au début du créneau : demande expirée, engagement annulé (le silence ne vaut pas accord)', async () => {
      const { bar } = await setup();
      const a = await assign(bar.id, bar.slots[1], users.v2);
      await move(bar.slots[1], at(11, 11), at(11, 15));
      const r = await pendingOf(a.id);
      await reconf.expireDue(at(11, 10));
      expect((await pendingOf(a.id)).id).toBe(r.id); // pas encore dû
      expect(await reconf.expireDue(at(11, 11))).toBeGreaterThanOrEqual(1);
      expect(
        (
          await prisma.assignment_reconfirmation.findUniqueOrThrow({
            where: { id: r.id },
          })
        ).status,
      ).toBe(reconfirmation_status.expired);
      const row = await prisma.task_assign.findUniqueOrThrow({
        where: { id: a.id },
      });
      expect(row.status).toBe(assignment_status.cancelled);
      expect(row.cancel_reason).toContain('non confirmé');
    });
  });
});
