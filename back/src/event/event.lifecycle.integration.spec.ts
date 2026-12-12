/**
 * Jalon 3a — cycle de vie des événements et droits, sur la base benevolink_test.
 * Vrais EventService / EventLifecycleService / ResourceAccessService / Prisma ;
 * géocodage simulé, domaines et catégories réels (« Autre »).
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { holdTransaction, waitForBlockedQuery } from 'src/testing/concurrency';
import {
  event_status,
  organization_status,
  task_type,
  user_apply_task_state,
  user_role,
} from 'prisma/generated/prisma/enums';
import { EventService } from './event.service';
import { EventLifecycleService } from './event-lifecycle.service';
import { DomainService } from 'src/domain/domain.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import type { CreateEventDto } from './dto/create-event.dto';
import type { CreateTaskDto } from 'src/task/dto/create-task.dto';
import { TaskService } from 'src/task/task.service';
import { ReconfirmationService } from 'src/schedule/reconfirmation.service';
import { WaitlistService } from 'src/application/waitlist.service';
import { WithdrawalService } from 'src/application/withdrawal.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';
import { DAY } from 'src/testing/helpers';

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.3a.${SUFFIX}@test.fr`;
const inDays = (d: number, hours = 0) =>
  new Date(Date.now() + d * DAY + hours * 3_600_000);

describe('Événements — cycle de vie et droits (intégration)', () => {
  let prisma: PrismaService;
  let events: EventService;
  let lifecycle: EventLifecycleService;
  let tasks: TaskService;
  let orgId: number;
  let otherOrgId: number;
  let suspendedOrgId: number;
  let addressId: number;

  const users: Record<
    'owner' | 'manager' | 'outsider' | 'volunteer' | 'admin' | 'unverified',
    AuthUser
  > = {} as never;

  const purgeTestData = async () => {
    const testUsers = await prisma.user.findMany({
      where: { mail: { contains: '.3a.', endsWith: '@test.fr' } },
      select: { id: true },
    });
    const ids = testUsers.map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const orgIds = orgs.map((o) => o.id);
    const evts = await prisma.event.findMany({
      where: { organization_id: { in: orgIds } },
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
    await prisma.media_association.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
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

  const draftDto = (
    overrides: Partial<CreateEventDto> = {},
  ): CreateEventDto => ({
    name: 'Fête du quartier',
    description: 'Une journée conviviale',
    organization_id: orgId,
    StartDate: inDays(10),
    EndDate: inDays(10, 8),
    address: {
      street: '1 rue du Parc',
      city: 'Nancy',
      postal_code: '54000',
      country: 'France',
    },
    ...overrides,
  });

  /** Tâche « pendant » de 2 h, compatible avec les dates de draftDto(). */
  const taskDto = (overrides: Partial<CreateTaskDto> = {}): CreateTaskDto => ({
    name: 'Accueil',
    description: 'Accueil du public',
    type: task_type.during,
    // Lot 6b : catégorie de mission (obligatoire hors brouillon et à la publication)
    category: 'Autre',
    slots: [{ start: inDays(10, 1), end: inDays(10, 3), capacity: 2 }],
    ...overrides,
  });

  /** Brouillon avec (par défaut) une tâche complète, créée par la route dédiée. */
  const createDraft = async (
    overrides: Partial<CreateEventDto>,
    user: AuthUser,
    withTask = true,
  ) => {
    const created = await events.create(draftDto(overrides), user);
    if (withTask) await tasks.createTask(created.id, taskDto(), user);
    return events.findOne(created.id, user);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        EventService,
        RewardSyncService,
        TaskService,
        EventLifecycleService,
        ResourceAccessService,
        KarmaService,
        BadgeService,
        ReviewService,
        {
          provide: ReconfirmationService,
          useValue: { expireDue: jest.fn().mockResolvedValue(0) },
        },
        {
          provide: WaitlistService,
          useValue: { expireOffers: jest.fn().mockResolvedValue(0) },
        },
        {
          provide: WithdrawalService,
          useValue: { purgeAttachments: jest.fn().mockResolvedValue(0) },
        },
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
    events = moduleRef.get(EventService);
    lifecycle = moduleRef.get(EventLifecycleService);
    tasks = moduleRef.get(TaskService);
    await purgeTestData();

    // Données de référence attendues sur toute installation (idempotent)
    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
    await prisma.skill_category.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });

    const roles = {
      owner: user_role.volunteer,
      manager: user_role.volunteer,
      outsider: user_role.volunteer,
      volunteer: user_role.volunteer,
      admin: user_role.admin,
      unverified: user_role.volunteer,
    } as const;
    for (const [name, role] of Object.entries(roles)) {
      const verified = name !== 'unverified';
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
          email_verified_at: verified ? new Date() : null,
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = { userId: u.id, role, emailVerified: verified };
    }
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    addressId = address.id;
    const mkOrg = async (owner: AuthUser, name: string) =>
      (
        await prisma.organization.create({
          data: {
            name: `${name} ${SUFFIX}`,
            description: 'Association de test 3a',
            user_id: owner.userId,
            address_id: addressId,
          },
        })
      ).id;
    orgId = await mkOrg(users.owner, 'Asso 3a');
    otherOrgId = await mkOrg(users.outsider, 'Asso tierce 3a');
    suspendedOrgId = await mkOrg(users.owner, 'Asso suspendue 3a');
    await prisma.organization.update({
      where: { id: suspendedOrgId },
      data: { status: organization_status.suspended },
    });
    await prisma.organization_manager.create({
      data: { organization_id: orgId, user_id: users.manager.userId },
    });
    // Gestionnaire non vérifié de l'association (publication refusée)
    await prisma.organization_manager.create({
      data: { organization_id: orgId, user_id: users.unverified.userId },
    });
  });

  afterAll(async () => {
    try {
      await purgeTestData();
    } finally {
      await prisma.$disconnect();
    }
  });

  describe('brouillon et droits', () => {
    it('création en brouillon, historisée, invisible du public', async () => {
      const created = await createDraft({}, users.manager);
      expect(created.status).toBe(event_status.draft);
      expect(created.canManage).toBe(true);
      expect(created.status_history).toHaveLength(1);
      expect(created.publishIssues).toEqual([]);
      await expect(events.findOne(created.id, undefined)).rejects.toThrow(
        NotFoundException,
      );
      await expect(events.findOne(created.id, users.volunteer)).rejects.toThrow(
        NotFoundException,
      );
      const list = await events.findAll(1);
      expect(list.Event.map((e) => e.id)).not.toContain(created.id);
    });

    it('contrôle de publication de la fiche = règles de publication (mission sans catégorie)', async () => {
      const created = await createDraft({}, users.manager, false);
      await tasks.createTask(
        created.id,
        taskDto({ name: 'Sans catégorie', category: undefined }),
        users.manager,
      );
      const issue =
        'Tâche « Sans catégorie » : choisissez sa catégorie de mission.';
      const draft = await events.findOne(created.id, users.manager);
      expect(draft.publishIssues).toEqual([issue]);
      await expect(events.publish(created.id, users.manager)).rejects.toThrow(
        issue,
      );

      // Catégorie choisie : plus rien à corriger, la publication passe
      const task = draft.task.find((t) => t.name === 'Sans catégorie')!;
      await tasks.updateTask(
        task.id,
        { category: 'Autre', version: task.version },
        users.manager,
      );
      expect(
        (await events.findOne(created.id, users.manager)).publishIssues,
      ).toEqual([]);
      await events.publish(created.id, users.manager);
      expect((await events.findOne(created.id, users.manager)).status).toBe(
        event_status.published,
      );
    });

    it("refus de créer pour l'association d'un tiers (403) ou suspendue (409)", async () => {
      await expect(
        createDraft({ organization_id: otherOrgId }, users.owner),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        createDraft({ organization_id: suspendedOrgId }, users.owner),
      ).rejects.toThrow(ConflictException);
    });

    it('un bénévole sans appartenance ne modifie ni ne publie', async () => {
      const { id } = await createDraft({}, users.owner);
      await expect(
        events.update(id, { name: 'Pirate' }, users.volunteer),
      ).rejects.toThrow(ForbiddenException);
      await expect(events.publish(id, users.outsider)).rejects.toThrow(
        ForbiddenException,
      );
      const db = await prisma.event.findUniqueOrThrow({ where: { id } });
      expect(db.name).toBe('Fête du quartier');
      expect(db.status).toBe(event_status.draft);
    });

    it('brouillon incomplet modifiable, publication refusée avec la liste des manques', async () => {
      const { id } = await createDraft({ name: undefined }, users.owner, false);
      const err = await events.publish(id, users.owner).catch((e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      const body = err.getResponse() as { code: string; issues: string[] };
      expect(body.code).toBe('EVENT_NOT_PUBLISHABLE');
      expect(body.issues.length).toBeGreaterThanOrEqual(2);
      await events.update(id, { name: 'Titre ajouté' }, users.owner);
      await tasks.createTask(id, taskDto(), users.owner);
      const published = await events.publish(id, users.owner);
      expect(published.status).toBe(event_status.published);
    });

    it('fin avant début refusée', async () => {
      await expect(
        createDraft({ StartDate: inDays(5), EndDate: inDays(4) }, users.owner),
      ).rejects.toThrow(BadRequestException);
    });

    it('suppression : brouillon oui, événement publié non', async () => {
      const { id } = await createDraft({}, users.owner);
      await expect(events.remove(id, users.outsider)).rejects.toThrow(
        ForbiddenException,
      );
      await events.remove(id, users.owner);
      expect(await prisma.event.count({ where: { id } })).toBe(0);

      const pub = await createDraft({}, users.owner);
      await events.publish(pub.id, users.owner);
      await expect(events.remove(pub.id, users.owner)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('publication', () => {
    it('adresse e-mail non vérifiée : publication refusée (403)', async () => {
      const { id } = await createDraft({}, users.owner);
      await expect(events.publish(id, users.unverified)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('association suspendue après création du brouillon : pas de publication (409)', async () => {
      const { id } = await createDraft({}, users.owner);
      await prisma.organization.update({
        where: { id: orgId },
        data: { status: organization_status.archived },
      });
      try {
        await expect(events.publish(id, users.owner)).rejects.toThrow(
          ConflictException,
        );
      } finally {
        await prisma.organization.update({
          where: { id: orgId },
          data: { status: organization_status.active },
        });
      }
    });

    it('publication par un gestionnaire, visible du public, double publication refusée', async () => {
      const { id } = await createDraft({}, users.owner);
      const published = await events.publish(id, users.manager);
      expect(published.status).toBe(event_status.published);
      expect(published.published_at).not.toBeNull();
      const publicView = await events.findOne(id, undefined);
      expect(publicView.canManage).toBe(false);
      expect(publicView).not.toHaveProperty('status_history');
      await expect(events.publish(id, users.owner)).rejects.toThrow(
        ConflictException,
      );
    });

    it('un créneau hors période est refusé dès sa création, ou à la publication si les dates changent', async () => {
      const { id } = await createDraft({}, users.owner, false);
      await expect(
        tasks.createTask(
          id,
          taskDto({
            slots: [{ start: inDays(12), end: inDays(12, 2), capacity: 1 }],
          }),
          users.owner,
        ),
      ).rejects.toThrow(BadRequestException);
      await tasks.createTask(id, taskDto(), users.owner);
      // Brouillon : l'événement est déplacé, le créneau devient hors période
      await events.update(
        id,
        { StartDate: inDays(20), EndDate: inDays(20, 8) },
        users.owner,
      );
      await expect(events.publish(id, users.owner)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('modification après publication (BL-EVT-03)', () => {
    let eventId: number;

    beforeAll(async () => {
      const { id } = await createDraft({}, users.owner);
      await events.publish(id, users.owner);
      eventId = id;
    });

    it('informations générales corrigeables', async () => {
      const updated = await events.update(
        eventId,
        { description: 'Description corrigée' },
        users.manager,
      );
      expect(updated.description).toBe('Description corrigée');
      expect(updated.status).toBe(event_status.published);
    });

    it('un événement publié ne peut pas devenir incomplet (annulé en bloc)', async () => {
      await expect(
        events.update(eventId, { name: '' }, users.owner),
      ).rejects.toThrow(BadRequestException);
      const only = await prisma.task.findFirstOrThrow({
        where: { event_id: eventId },
      });
      // Dernière tâche d'un événement publié : suppression refusée, rien n'est effacé
      await expect(
        tasks.deleteTask(only.id, only.version, users.owner),
      ).rejects.toThrow(BadRequestException);
      const db = await prisma.event.findUniqueOrThrow({
        where: { id: eventId },
        include: { task: true },
      });
      expect(db.name).toBe('Fête du quartier');
      expect(db.task).toHaveLength(1);
    });

    it("changement d'association refusé après publication", async () => {
      await expect(
        events.update(eventId, { organization_id: otherOrgId }, users.admin),
      ).rejects.toThrow(ConflictException);
    });

    it('dates : changement mineur historisé avec inscrits si aucun créneau ne bouge ; créneau hors période refusé (rien de muté)', async () => {
      const event = await prisma.event.findUniqueOrThrow({
        where: { id: eventId },
        include: { task: true },
      });
      const newEnd = inDays(10, 9);
      await events.update(eventId, { EndDate: newEnd }, users.owner);
      const firstSlot = await prisma.task_slot.findFirstOrThrow({
        where: { task_id: event.task[0].id },
      });
      const assign = await prisma.task_assign.create({
        data: {
          task_id: event.task[0].id,
          slot_id: firstSlot.id,
          user_id: users.volunteer.userId,
          slot_task: [],
        },
      });
      // Créneaux inchangés : l'engagement du bénévole n'est pas touché, pas de reconfirmation
      const laterEnd = inDays(10, 10);
      await events.update(eventId, { EndDate: laterEnd }, users.owner);
      expect(
        (
          await prisma.task_assign.findUniqueOrThrow({
            where: { id: assign.id },
          })
        ).status,
      ).toBe('active');
      expect(
        await prisma.assignment_reconfirmation.count({
          where: { slot_id: firstSlot.id },
        }),
      ).toBe(0);
      const change = await prisma.schedule_change.findFirstOrThrow({
        where: { event_id: eventId, scope: 'event' },
        orderBy: { id: 'desc' },
      });
      expect(change.requires_reconfirmation).toBe(false);
      expect(Math.floor(change.new_end!.getTime() / 1000)).toBe(
        Math.floor(laterEnd.getTime() / 1000),
      );

      // Fin avant la fin des créneaux : refus, rien de muté
      const err = await events
        .update(
          eventId,
          { EndDate: new Date(event.start!.getTime() + 60_000) },
          users.owner,
        )
        .catch((e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      const after = await prisma.event.findUniqueOrThrow({
        where: { id: eventId },
      });
      // DATETIME(0) : précision à la seconde
      expect(Math.floor(after.end!.getTime() / 1000)).toBe(
        Math.floor(laterEnd.getTime() / 1000),
      );
    });

    it('une tâche avec bénévole inscrit ne peut pas être supprimée', async () => {
      const task = await prisma.task.findFirstOrThrow({
        where: { event_id: eventId },
      });
      await expect(
        tasks.deleteTask(task.id, task.version, users.owner),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('annulation (BL-EVT-04)', () => {
    it('motif conservé, candidatures actives annulées, inscriptions et historique conservés', async () => {
      const { id } = await createDraft({}, users.owner);
      await events.publish(id, users.owner);
      const task = await prisma.task.findFirstOrThrow({
        where: { event_id: id },
      });
      await prisma.task_assign.create({
        data: {
          task_id: task.id,
          user_id: users.volunteer.userId,
          slot_task: [],
        },
      });
      await prisma.user_apply_task.create({
        data: {
          task_id: task.id,
          user_id: users.outsider.userId,
          state: user_apply_task_state.in_progress,
          slot_task: [],
        },
      });
      await expect(
        events.cancel(id, 'Intempéries', users.volunteer),
      ).rejects.toThrow(ForbiddenException);

      const cancelled = await events.cancel(id, 'Intempéries', users.owner);
      expect(cancelled.status).toBe(event_status.cancelled);
      expect(cancelled.cancellation_reason).toBe('Intempéries');
      expect(cancelled.cancelledApplications).toBe(1);
      expect(cancelled.cancelledAssignments).toBe(1);
      // Affectation conservée (historique), passée « cancelled » avec le motif
      const assign = await prisma.task_assign.findFirstOrThrow({
        where: { task_id: task.id },
      });
      expect(assign.status).toBe('cancelled');
      expect(assign.cancel_reason).toContain('Intempéries');
      const app = await prisma.user_apply_task.findFirstOrThrow({
        where: { task_id: task.id },
      });
      expect(app.state).toBe(user_apply_task_state.cancelled);
      expect(
        (await prisma.task.findUniqueOrThrow({ where: { id: task.id } }))
          .status,
      ).toBe('canceled');

      // Absent des listes publiques, mais consultable ; état terminal
      expect((await events.findAll(1)).Event.map((e) => e.id)).not.toContain(
        id,
      );
      await expect(events.findOne(id, undefined)).resolves.toBeDefined();
      await expect(events.cancel(id, 'Encore', users.owner)).rejects.toThrow(
        ConflictException,
      );
      await expect(
        events.update(id, { name: 'Relance' }, users.owner),
      ).rejects.toThrow(ConflictException);
      await expect(events.close(id, users.owner)).rejects.toThrow(
        ConflictException,
      );
      const history = await prisma.event_status_history.findMany({
        where: { event_id: id },
        orderBy: { id: 'asc' },
      });
      expect(history.map((h) => h.to_status)).toEqual([
        event_status.draft,
        event_status.published,
        event_status.cancelled,
      ]);
    });

    it("un brouillon ne s'annule pas", async () => {
      const { id } = await createDraft({}, users.owner);
      await expect(events.cancel(id, 'Raison', users.owner)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('clôture (BL-EVT-05)', () => {
    /** Événement publié directement en base, dates choisies (passées possibles). */
    const seedPublished = async (start: Date, end: Date) => {
      const { id } = await createDraft({}, users.owner);
      await prisma.event.update({
        where: { id },
        data: { status: event_status.published, start, end },
      });
      // Créneaux dans la période publique (fixture cohérente avec la fin effective, lot 7a)
      await prisma.task_slot.updateMany({
        where: { task: { event_id: id } },
        data: { start, end },
      });
      return id;
    };

    it('pas de clôture avant la fin prévue, puis clôture manuelle unique', async () => {
      const future = await seedPublished(inDays(1), inDays(2));
      await expect(events.close(future, users.owner)).rejects.toThrow(
        ConflictException,
      );
      const past = await seedPublished(inDays(-2), inDays(-1));
      const closed = await events.close(past, users.manager);
      expect(closed.status).toBe(event_status.end);
      expect(closed.closed_at).not.toBeNull();
      await expect(events.close(past, users.owner)).rejects.toThrow(
        ConflictException,
      );
    });

    it('transitions automatiques : en cours au début, terminé à la fin, brouillon intact', async () => {
      const running = await seedPublished(inDays(0, -1), inDays(0, 2));
      const finished = await seedPublished(inDays(-3), inDays(-2));
      const draft = await createDraft(
        { StartDate: inDays(-3), EndDate: inDays(-2) },
        users.owner,
        false,
      );
      await lifecycle.syncTimeBasedStatuses();
      const status = async (id: number) =>
        (await prisma.event.findUniqueOrThrow({ where: { id } })).status;
      expect(await status(running)).toBe(event_status.in_progress);
      expect(await status(finished)).toBe(event_status.end);
      expect(await status(draft.id)).toBe(event_status.draft);
      const auto = await prisma.event_status_history.findFirstOrThrow({
        where: { event_id: finished, to_status: event_status.end },
      });
      expect(auto.user_id).toBeNull();
      // En cours : dates figées
      await expect(
        events.update(running, { EndDate: inDays(0, 5) }, users.owner),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('fin effective (lot 7a)', () => {
    const seed = async (start: Date, end: Date) => {
      const { id } = await createDraft({}, users.owner);
      await prisma.event.update({
        where: { id },
        data: { status: event_status.in_progress, start, end },
      });
      await prisma.task_slot.updateMany({
        where: { task: { event_id: id } },
        data: { start, end },
      });
      return id;
    };
    const read = (id: number) =>
      prisma.event.findUniqueOrThrow({ where: { id } });

    /** Mission « after » ajoutée en base sur l'événement, créneau [start, end]. */
    const addAfterSlot = async (eventId: number, start: Date, end: Date) => {
      const task = await prisma.task.findFirstOrThrow({
        where: { event_id: eventId },
      });
      const after = await prisma.task.create({
        data: {
          name: 'Rangement',
          description: 'Rangement après l’événement',
          status: task.status,
          type: task_type.after,
          number_of_volunteer: 2,
          start,
          end,
          event_id: eventId,
          slot_task: [],
        },
      });
      return prisma.task_slot.create({
        data: { task_id: after.id, start, end, capacity: 2 },
      });
    };

    it('mission after après la date publique : l’événement reste en cours, puis clôture à la fin de la mission', async () => {
      const id = await seed(inDays(-1), inDays(0, -3));
      const publicEnd = (await read(id)).end!;
      const slot = await addAfterSlot(id, inDays(0, -2), inDays(0, 2));
      await lifecycle.syncTimeBasedStatuses();
      expect((await read(id)).status).toBe(event_status.in_progress);
      // Clôture manuelle refusée avant la fin de la dernière mission
      await expect(events.close(id, users.owner)).rejects.toThrow(
        ConflictException,
      );
      const updated = await prisma.task_slot.update({
        where: { id: slot.id },
        data: { end: inDays(0, -1) },
      });
      await lifecycle.syncTimeBasedStatuses();
      const closed = await read(id);
      expect(closed.status).toBe(event_status.end);
      // Fin opérationnelle enregistrée ; dates publiques inchangées
      expect(closed.closed_at).toEqual(updated.end);
      expect(closed.end).toEqual(publicEnd);
    });

    it('mission after annulée : ignorée, clôture à la fin publique', async () => {
      const id = await seed(inDays(-1), inDays(0, -3));
      const slot = await addAfterSlot(id, inDays(0, -2), inDays(0, 5));
      await prisma.task_slot.update({
        where: { id: slot.id },
        data: { status: 'cancelled' },
      });
      await lifecycle.syncTimeBasedStatuses();
      expect((await read(id)).status).toBe(event_status.end);
    });

    it('événement déjà terminé avant le lot 7a : jamais rouvert par une mission after postérieure', async () => {
      const id = await seed(inDays(-3), inDays(-2));
      const before = await prisma.event.update({
        where: { id },
        data: { status: event_status.end, closed_at: inDays(-2) },
      });
      await addAfterSlot(id, inDays(-2), inDays(0, 4));
      await lifecycle.syncTimeBasedStatuses();
      const e = await read(id);
      expect(e.status).toBe(event_status.end);
      expect(e.closed_at).toEqual(before.closed_at);
    });
  });

  /**
   * C2 : transactions entrelacées par synchronisation explicite. Une transaction concurrente
   * tient un verrou ; l'opération testée est lancée, on attend qu'elle soit BLOQUÉE sur ce
   * verrou (requête visible dans PROCESSLIST), puis la transaction concurrente est validée.
   */
  describe('concurrence (C2)', () => {
    const published = async () => {
      const { id } = await createDraft({}, users.owner);
      await events.publish(id, users.owner);
      const slot = await prisma.task_slot.findFirstOrThrow({
        where: { task: { event_id: id } },
        select: { id: true, task_id: true },
      });
      return { id, slot };
    };

    it('annulation : une affectation validée pendant l’attente du verrou est annulée ET son bénévole prévenu', async () => {
      const { id, slot } = await published();
      // Décision d'acceptation concurrente (verrou partagé de la tâche, comme decide)
      const held = await holdTransaction(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM task WHERE id = ${slot.task_id} LOCK IN SHARE MODE`;
        await tx.task_assign.create({
          data: {
            task_id: slot.task_id,
            slot_id: slot.id,
            user_id: users.volunteer.userId,
            active_slot_id: slot.id,
            slot_task: [],
          },
        });
      });
      const cancelling = events.cancel(id, 'Intempéries', users.owner).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      await waitForBlockedQuery(prisma, 'FROM task WHERE event_id');
      await held.commit();
      const result = await cancelling;
      expect('value' in result && result.value.cancelledAssignments).toBe(1);
      const assignment = await prisma.task_assign.findFirstOrThrow({
        where: { slot_id: slot.id, user_id: users.volunteer.userId },
      });
      expect(assignment.status).toBe('cancelled');
      expect(assignment.active_slot_id).toBeNull();
      expect(
        await prisma.notification.count({
          where: {
            user_id: users.volunteer.userId,
            kind: 'event_cancelled',
            event_id: id,
          },
        }),
      ).toBe(1);
    });

    it('modification : événement annulé pendant l’attente du verrou → 409, rien écrit', async () => {
      const { id } = await published();
      const held = await holdTransaction(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM event WHERE id = ${id} FOR UPDATE`;
        await tx.event.update({
          where: { id },
          data: { status: event_status.cancelled, cancelled_at: new Date() },
        });
      });
      const updating = events
        .update(id, { name: 'Renommé pendant l’annulation' }, users.owner)
        .then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        );
      await waitForBlockedQuery(prisma, 'FROM event WHERE id');
      await held.commit();
      const result = await updating;
      expect('error' in result && result.error).toBeInstanceOf(
        ConflictException,
      );
      expect(
        (
          (result as { error: ConflictException }).error.getResponse() as {
            code?: string;
          }
        ).code,
      ).toBe('EVENT_LOCKED');
      const after = await prisma.event.findUniqueOrThrow({ where: { id } });
      expect(after.name).not.toBe('Renommé pendant l’annulation');
      expect(after.status).toBe(event_status.cancelled);
    });

    /** Événement en cours, fin publique passée, une mission « after » déjà terminée. */
    const ended = async () => {
      const { id } = await createDraft({}, users.owner);
      const start = inDays(-1);
      const end = inDays(0, -3);
      await prisma.event.update({
        where: { id },
        data: { status: event_status.in_progress, start, end },
      });
      await prisma.task_slot.updateMany({
        where: { task: { event_id: id } },
        data: { start, end },
      });
      const task = await prisma.task.findFirstOrThrow({
        where: { event_id: id },
      });
      const after = await prisma.task.create({
        data: {
          name: 'Rangement',
          description: 'Rangement après l’événement',
          status: task.status,
          type: task_type.after,
          number_of_volunteer: 2,
          start: inDays(0, -3),
          end: inDays(0, -2),
          event_id: id,
          slot_task: [],
        },
      });
      const slot = await prisma.task_slot.create({
        data: {
          task_id: after.id,
          start: inDays(0, -3),
          end: inDays(0, -2),
          capacity: 2,
        },
      });
      return { id, afterTaskId: after.id, slotId: slot.id };
    };

    it('clôture automatique : créneau futur ajouté pendant l’attente du verrou → l’événement reste en cours', async () => {
      const { id, afterTaskId } = await ended();
      // Écriture de créneau concurrente (verrou partagé de l'événement, comme TaskService)
      const held = await holdTransaction(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM event WHERE id = ${id} LOCK IN SHARE MODE`;
        await tx.task_slot.create({
          data: {
            task_id: afterTaskId,
            start: inDays(0, -1),
            end: inDays(0, 3),
            capacity: 2,
          },
        });
      });
      const syncing = lifecycle.syncTimeBasedStatuses();
      await waitForBlockedQuery(prisma, 'FROM event WHERE id');
      await held.commit();
      await syncing;
      const e = await prisma.event.findUniqueOrThrow({ where: { id } });
      expect(e.status).toBe(event_status.in_progress);
      expect(e.closed_at).toBeNull();
    });

    it('clôture automatique : closed_at = fin effective recalculée sous verrou', async () => {
      const { id, slotId } = await ended();
      const moved = new Date(Math.floor(inDays(0, -1).getTime() / 1000) * 1000);
      // Report concurrent de la dernière mission, toujours terminée mais plus tard
      const held = await holdTransaction(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM event WHERE id = ${id} LOCK IN SHARE MODE`;
        await tx.task_slot.update({
          where: { id: slotId },
          data: { end: moved },
        });
      });
      const syncing = lifecycle.syncTimeBasedStatuses();
      await waitForBlockedQuery(prisma, 'FROM event WHERE id');
      await held.commit();
      await syncing;
      const e = await prisma.event.findUniqueOrThrow({ where: { id } });
      expect(e.status).toBe(event_status.end);
      expect(e.closed_at).toEqual(moved);
    });
  });

  describe('liste « Mes événements »', () => {
    it('membre : tous statuts de ses associations ; tiers : rien', async () => {
      const mine = await events.findManaged(users.manager, {});
      expect(mine.events.length).toBeGreaterThan(0);
      expect(mine.events.every((e) => e.organization_id === orgId)).toBe(true);
      expect(mine.counts.draft).toBeGreaterThan(0);
      expect(mine.counts.cancelled).toBeGreaterThan(0);
      expect(mine.organizations.map((o) => o.id)).toEqual([orgId]);

      const drafts = await events.findManaged(users.owner, {
        status: event_status.draft,
      });
      expect(drafts.events.every((e) => e.status === 'draft')).toBe(true);

      const volunteer = await events.findManaged(users.volunteer, {});
      expect(volunteer.events).toEqual([]);
      const foreignFilter = await events.findManaged(users.outsider, {
        organizationId: orgId,
      });
      expect(foreignFilter.events).toEqual([]);
    });
  });
});
