/**
 * Jalon 3b — tâches et créneaux : droits, horaires, capacités, inscrits, concurrence,
 * préservation des données. Base benevolink_test, vrais services et Prisma.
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
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  task_slot_status,
  task_type,
  user_apply_task_state,
  user_role,
} from 'prisma/generated/prisma/enums';
import { TaskService } from './task.service';
import { EventService } from 'src/event/event.service';
import { DomainService } from 'src/domain/domain.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import type { CreateTaskDto } from './dto/create-task.dto';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.3b.${SUFFIX}@test.fr`;
const DAY = 86_400_000;
/** Instant à J+d, heure h (heures fractionnaires possibles), arrondi à la seconde. */
const at = (d: number, h = 0) =>
  new Date(Math.floor((BASE + d * DAY + h * 3_600_000) / 1000) * 1000);
let BASE = 0;

const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;

describe('Tâches et créneaux (intégration)', () => {
  let prisma: PrismaService;
  let tasks: TaskService;
  let events: EventService;
  let orgId: number;
  const users: Record<
    'owner' | 'manager' | 'outsider' | 'volunteer' | 'volunteer2',
    AuthUser
  > = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.3b.', endsWith: '@test.fr' } },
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
      where: { slot: taskWhere },
    });
    await prisma.schedule_change.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: eventIds } } });
    await prisma.event_domain.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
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

  /** Événement de 2 jours (J+10 8 h → J+11 22 h), brouillon ou publié. */
  const createEvent = async () => {
    const event = await events.create(
      {
        name: 'Festival 3b',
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
    return event.id;
  };

  const taskDto = (overrides: Partial<CreateTaskDto> = {}): CreateTaskDto => ({
    name: 'Bar',
    description: 'Tenue du bar',
    type: task_type.during,
    // Lot 6b : catégorie de mission (obligatoire hors brouillon et à la publication)
    category: 'Autre',
    skills: ['Service en salle'],
    slots: [
      { start: at(10, 10), end: at(10, 14), capacity: 3 },
      // Traverse minuit : 22 h → 2 h
      { start: at(10, 22), end: at(11, 2), capacity: 2 },
      { start: at(11, 10), end: at(11, 14), capacity: 4 },
    ],
    ...overrides,
  });

  const assign = (taskId: number, slotId: number, user: AuthUser) =>
    prisma.task_assign.create({
      data: {
        task_id: taskId,
        slot_id: slotId,
        user_id: user.userId,
        slot_task: [],
      },
    });

  beforeAll(async () => {
    BASE = Math.floor(Date.now() / DAY) * DAY; // minuit UTC du jour
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaskService,
        EventService,
        RewardSyncService,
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
    await purge();
    for (const name of ['Autre', 'Restauration']) {
      await prisma.skill_category.upsert({
        where: { name },
        update: {},
        create: { name },
      });
    }
    await prisma.skill.upsert({
      where: { name: 'Service en salle' },
      update: { status: 'approved' },
      create: { name: 'Service en salle', status: 'approved' },
    });
    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
    for (const name of Object.keys({
      owner: 1,
      manager: 1,
      outsider: 1,
      volunteer: 1,
      volunteer2: 1,
    })) {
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
          name: `Asso 3b ${SUFFIX}`,
          description: 'Association de test 3b',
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

  describe('création et droits', () => {
    it('le gestionnaire crée une tâche multi-créneaux ; période et besoins dérivés', async () => {
      const eventId = await createEvent();
      const task = await tasks.createTask(eventId, taskDto(), users.manager);
      expect(task.slots).toHaveLength(3);
      expect(task.number_of_volunteer).toBe(9);
      expect(task.start.getTime()).toBe(at(10, 10).getTime());
      expect(task.end.getTime()).toBe(at(11, 14).getTime());
      expect(task.skills).toEqual(['Service en salle']);
      expect(task.slots.map((s) => s.remaining)).toEqual([3, 2, 4]);
      expect(task.slots.every((s) => s.availability === 'open')).toBe(true);
    });

    it('un tiers ou un bénévole ne peut ni créer, ni modifier, ni supprimer', async () => {
      const eventId = await createEvent();
      await expect(
        tasks.createTask(eventId, taskDto(), users.outsider),
      ).rejects.toThrow(ForbiddenException);
      const task = await tasks.createTask(eventId, taskDto(), users.owner);
      const slot = task.slots[0];
      await expect(
        tasks.updateTask(
          task.id,
          { name: 'X', version: task.version },
          users.volunteer,
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        tasks.updateSlot(
          slot.id,
          { capacity: 10, version: slot.version },
          users.outsider,
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        tasks.deleteSlot(slot.id, slot.version, users.volunteer),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        tasks.deleteTask(task.id, task.version, users.outsider),
      ).rejects.toThrow(ForbiddenException);
      expect(
        await prisma.task_slot.count({ where: { task_id: task.id } }),
      ).toBe(3);
    });

    it.each([
      ['fin avant début', { start: at(10, 12), end: at(10, 11), capacity: 1 }],
      ['plus de 24 h', { start: at(10, 9), end: at(11, 10), capacity: 1 }],
      [
        'hors période (pendant)',
        { start: at(9, 10), end: at(9, 12), capacity: 1 },
      ],
      ['capacité nulle', { start: at(10, 10), end: at(10, 12), capacity: 0 }],
    ])('créneau refusé : %s', async (_l, slot) => {
      const eventId = await createEvent();
      await expect(
        tasks.createTask(eventId, taskDto({ slots: [slot] }), users.owner),
      ).rejects.toThrow(BadRequestException);
      expect(await prisma.task.count({ where: { event_id: eventId } })).toBe(0);
    });

    it('phases : « avant » la veille, « après » le lendemain', async () => {
      const eventId = await createEvent();
      await expect(
        tasks.createTask(
          eventId,
          taskDto({
            type: task_type.before,
            slots: [{ start: at(9, 14), end: at(9, 18), capacity: 2 }],
          }),
          users.owner,
        ),
      ).resolves.toBeDefined();
      await expect(
        tasks.createTask(
          eventId,
          taskDto({
            type: task_type.after,
            slots: [{ start: at(11, 21), end: at(12, 1), capacity: 2 }],
          }),
          users.owner,
        ),
      ).resolves.toBeDefined();
      await expect(
        tasks.createTask(
          eventId,
          taskDto({
            type: task_type.before,
            slots: [{ start: at(10, 12), end: at(10, 13), capacity: 2 }],
          }),
          users.owner,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('créneaux avec bénévoles inscrits', () => {
    let taskId: number;
    let slotId: number;

    beforeAll(async () => {
      const eventId = await createEvent();
      const task = await tasks.createTask(eventId, taskDto(), users.owner);
      taskId = task.id;
      slotId = task.slots[0].id;
      await assign(taskId, slotId, users.volunteer);
      await prisma.user_apply_task.create({
        data: {
          task_id: taskId,
          slot_id: task.slots[1].id,
          user_id: users.volunteer2.userId,
          state: user_apply_task_state.denied,
          slot_task: [],
        },
      });
    });

    const slotNow = (id: number) =>
      prisma.task_slot.findUniqueOrThrow({ where: { id } });

    it('places restantes calculées depuis les affectations réelles', async () => {
      const [task] = (
        await tasks.findAllTaskOneEvent(
          (await prisma.task.findUniqueOrThrow({ where: { id: taskId } }))
            .event_id,
        )
      ).filter((t) => t.id === taskId);
      expect(task.slots[0].assigned).toBe(1);
      expect(task.slots[0].remaining).toBe(2);
    });

    it('capacité égale aux affectés acceptée (créneau complet), capacité nulle refusée', async () => {
      const s = await slotNow(slotId);
      const updated = await tasks.updateSlot(
        slotId,
        { capacity: 1, version: s.version },
        users.owner,
      );
      const slot = updated.slots.find((x) => x.id === slotId)!;
      expect(slot.availability).toBe('full');
      expect(slot.remaining).toBe(0);
      await expect(
        tasks.updateSlot(
          slotId,
          { capacity: 0, version: s.version + 1 },
          users.owner,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('réduction sous le nombre d’affectés refusée (409 CAPACITY_BELOW_ASSIGNED)', async () => {
      let s = await slotNow(slotId);
      await tasks.updateSlot(
        slotId,
        { capacity: 3, version: s.version },
        users.owner,
      );
      await assign(taskId, slotId, users.volunteer2);
      s = await slotNow(slotId);
      const err = await tasks
        .updateSlot(slotId, { capacity: 1, version: s.version }, users.owner)
        .catch((e) => e);
      expect(codeOf(err)).toBe('CAPACITY_BELOW_ASSIGNED');
      expect((await slotNow(slotId)).capacity).toBe(3);
    });

    it('horaires figés avec inscrits (RECONFIRMATION_REQUIRED), rien de muté', async () => {
      const s = await slotNow(slotId);
      const err = await tasks
        .updateSlot(
          slotId,
          { start: at(10, 11), end: at(10, 15), version: s.version },
          users.owner,
        )
        .catch((e) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(codeOf(err)).toBe('RECONFIRMATION_REQUIRED');
      expect((await slotNow(slotId)).start.getTime()).toBe(s.start.getTime());
    });

    it('suppression refusée avec inscrit ou candidature (même refusée) ; fermeture possible', async () => {
      const s = await slotNow(slotId);
      const e1 = await tasks
        .deleteSlot(slotId, s.version, users.owner)
        .catch((e) => e);
      expect(codeOf(e1)).toBe('SLOT_HAS_VOLUNTEERS');
      const withApplication = (
        await prisma.task_slot.findMany({
          where: { task_id: taskId },
          orderBy: { start: 'asc' },
        })
      )[1];
      const e2 = await tasks
        .deleteSlot(withApplication.id, withApplication.version, users.owner)
        .catch((e) => e);
      expect(codeOf(e2)).toBe('SLOT_HAS_VOLUNTEERS');

      const closed = await tasks.updateSlot(
        slotId,
        { status: task_slot_status.closed, version: s.version },
        users.owner,
      );
      expect(closed.slots.find((x) => x.id === slotId)!.availability).toBe(
        'closed',
      );
      expect(
        await prisma.task_assign.count({ where: { slot_id: slotId } }),
      ).toBeGreaterThan(0);

      const t = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
      const e3 = await tasks
        .deleteTask(taskId, t.version, users.owner)
        .catch((e) => e);
      expect(codeOf(e3)).toBe('TASK_HAS_VOLUNTEERS');
    });

    it('un créneau libre se retire ; la tâche et ses affectations restent intactes', async () => {
      const free = (
        await prisma.task_slot.findMany({
          where: { task_id: taskId },
          orderBy: { start: 'asc' },
        })
      )[2];
      const before = await prisma.task_assign.findMany({
        where: { task_id: taskId },
      });
      const slotIdsBefore = (
        await prisma.task_slot.findMany({ where: { task_id: taskId } })
      ).map((x) => x.id);
      const updated = await tasks.deleteSlot(
        free.id,
        free.version,
        users.owner,
      );
      expect(updated.slots.map((x) => x.id)).toEqual(
        slotIdsBefore.filter((id) => id !== free.id).sort((a, b) => a - b),
      );
      expect(
        await prisma.task_assign.findMany({ where: { task_id: taskId } }),
      ).toEqual(before);
      // Besoins recalculés sans le créneau retiré
      expect(updated.number_of_volunteer).toBe(
        updated.slots.reduce((sum, x) => sum + x.capacity, 0),
      );
    });

    it('modifier la tâche ne recrée ni créneaux ni affectations', async () => {
      const t = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
      const slotsBefore = await prisma.task_slot.findMany({
        where: { task_id: taskId },
      });
      const updated = await tasks.updateTask(
        taskId,
        { name: 'Bar principal', skills: [], version: t.version },
        users.manager,
      );
      expect(updated.name).toBe('Bar principal');
      expect(updated.skills).toEqual([]);
      expect(
        await prisma.task_slot.findMany({ where: { task_id: taskId } }),
      ).toEqual(slotsBefore);
    });
  });

  describe('concurrence', () => {
    it('version périmée : 409 STALE_VERSION', async () => {
      const eventId = await createEvent();
      const task = await tasks.createTask(eventId, taskDto(), users.owner);
      await tasks.updateTask(
        task.id,
        { name: 'A', version: task.version },
        users.owner,
      );
      const err = await tasks
        .updateTask(
          task.id,
          { name: 'B', version: task.version },
          users.manager,
        )
        .catch((e) => e);
      expect(codeOf(err)).toBe('STALE_VERSION');
      expect(
        (await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).name,
      ).toBe('A');
    });

    it('deux modifications simultanées d’un créneau : une seule aboutit', async () => {
      const eventId = await createEvent();
      const task = await tasks.createTask(eventId, taskDto(), users.owner);
      const slot = task.slots[0];
      const results = await Promise.allSettled([
        tasks.updateSlot(
          slot.id,
          { capacity: 7, version: slot.version },
          users.owner,
        ),
        tasks.updateSlot(
          slot.id,
          { capacity: 8, version: slot.version },
          users.manager,
        ),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find(
        (r) => r.status === 'rejected',
      ) as PromiseRejectedResult;
      expect(codeOf(rejected.reason)).toBe('STALE_VERSION');
      const db = await prisma.task_slot.findUniqueOrThrow({
        where: { id: slot.id },
      });
      expect([7, 8]).toContain(db.capacity);
      expect(db.version).toBe(slot.version + 1);
    });
  });

  describe('cycle de vie de l’événement', () => {
    it('publié : nouveau créneau dans le passé refusé ; dernière tâche non supprimable', async () => {
      const eventId = await createEvent();
      const task = await tasks.createTask(eventId, taskDto(), users.owner);
      await events.publish(eventId, users.owner);
      const t = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      await expect(
        tasks.addSlot(
          task.id,
          {
            start: at(-1, 10),
            end: at(-1, 12),
            capacity: 1,
            version: t.version,
          },
          users.owner,
        ),
      ).rejects.toThrow(BadRequestException);
      const e = await tasks
        .deleteTask(task.id, t.version, users.owner)
        .catch((x) => x);
      expect(codeOf(e)).toBe('EVENT_NOT_PUBLISHABLE');
      expect(await prisma.task.count({ where: { id: task.id } })).toBe(1);
    });

    it('annulé : créneaux annulés et tâches en lecture seule', async () => {
      const eventId = await createEvent();
      const task = await tasks.createTask(eventId, taskDto(), users.owner);
      await events.publish(eventId, users.owner);
      await events.cancel(eventId, 'Intempéries', users.owner);
      const slots = await prisma.task_slot.findMany({
        where: { task_id: task.id },
      });
      expect(slots.every((s) => s.status === task_slot_status.cancelled)).toBe(
        true,
      );
      const e1 = await tasks
        .createTask(eventId, taskDto(), users.owner)
        .catch((x) => x);
      expect(codeOf(e1)).toBe('EVENT_LOCKED');
      const e2 = await tasks
        .updateSlot(
          slots[0].id,
          { capacity: 9, version: slots[0].version },
          users.owner,
        )
        .catch((x) => x);
      expect(codeOf(e2)).toBe('EVENT_LOCKED');
      const view = await events.findOne(eventId, undefined);
      expect(
        view.task[0].slots.every((s) => s.availability === 'cancelled'),
      ).toBe(true);
    });
  });
});
