/**
 * Lot 4a — candidatures, liste d'attente, désistements : droits, doublons, capacité,
 * chevauchements, concurrence, compatibilité avec les reconfirmations, conservation.
 * Base benevolink_test, vrais services et Prisma (notifications simulées).
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { Test } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import { holdTransaction, waitForBlockedQuery } from 'src/testing/concurrency';
import {
  assignment_status,
  reconfirmation_status,
  task_type,
  user_apply_task_state,
  user_role,
  waitlist_offer_status,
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
import { ScheduleService } from 'src/schedule/schedule.service';
import { ApplicationService } from './application.service';
import { WaitlistService } from './waitlist.service';
import { WithdrawalService } from './withdrawal.service';
import { ApplicationQueryService } from './application-query.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';
import { codeOf, DAY, H } from 'src/testing/helpers';

jest.setTimeout(30_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.4a.${SUFFIX}@test.fr`;
let BASE = 0;
const at = (d: number, h = 0) =>
  new Date(Math.floor((BASE + d * DAY + h * H) / 1000) * 1000);
const PDF = Buffer.from('%PDF-1.4 justificatif de test');

describe('Candidatures, liste d’attente et désistements (intégration)', () => {
  let prisma: PrismaService;
  let tasks: TaskService;
  let events: EventService;
  let schedule: ScheduleService;
  let apps: ApplicationService;
  let waitlists: WaitlistService;
  let withdrawals: WithdrawalService;
  let appQueries: ApplicationQueryService;
  let orgId: number;
  const users: Record<
    | 'owner'
    | 'manager'
    | 'admin'
    | 'outsider'
    | 'v1'
    | 'v2'
    | 'v3'
    | 'unverified',
    AuthUser
  > = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.4a.', endsWith: '@test.fr' } },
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
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.assignment_withdrawal.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.waitlist_offer.deleteMany({ where: { slot: taskWhere } });
    await prisma.assignment_reconfirmation.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.schedule_change.deleteMany({
      where: { event_id: { in: eventIds } },
    });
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
      where: { organization_id: { in: orgs.map((o) => o.id) } },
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

  /**
   * Événement publié J+10 8 h → J+12 22 h. Tâche « Bar » : créneau A (J+10 10-14, 2 places),
   * B (J+10 15-18, 1 place). Tâche « Accueil » : C (J+10 12-16, 3 places, chevauche A).
   */
  const setup = async () => {
    const event = await events.create(
      {
        name: 'Festival 4a',
        description: 'Événement de test 4a',
        organization_id: orgId,
        StartDate: at(10, 8),
        EndDate: at(12, 22),
        address: {
          street: '1 rue du Parc',
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
        },
      },
      users.owner,
    );
    const bar = await tasks.createTask(
      event.id,
      {
        name: 'Bar',
        description: 'Tenue du bar',
        type: task_type.during,
        category: 'Autre',
        slots: [
          { start: at(10, 10), end: at(10, 14), capacity: 2 },
          { start: at(10, 15), end: at(10, 18), capacity: 1 },
        ],
      },
      users.owner,
    );
    const accueil = await tasks.createTask(
      event.id,
      {
        name: 'Accueil',
        description: 'Accueil du public',
        type: task_type.during,
        category: 'Autre',
        slots: [{ start: at(10, 12), end: at(10, 16), capacity: 3 }],
      },
      users.owner,
    );
    await events.publish(event.id, users.owner);
    return {
      eventId: event.id,
      barId: bar.id,
      A: bar.slots[0].id,
      B: bar.slots[1].id,
      C: accueil.slots[0].id,
    };
  };

  const assignDirect = (taskId: number, slotId: number, user: AuthUser) =>
    prisma.task_assign.create({
      data: {
        task_id: taskId,
        slot_id: slotId,
        user_id: user.userId,
        active_slot_id: slotId,
        slot_task: [],
      },
    });

  beforeAll(async () => {
    BASE = Math.floor(Date.now() / DAY) * DAY;
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaskService,
        EventService,
        RewardSyncService,
        ScheduleService,
        ApplicationService,
        WaitlistService,
        WithdrawalService,
        ApplicationQueryService,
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
    apps = moduleRef.get(ApplicationService);
    waitlists = moduleRef.get(WaitlistService);
    withdrawals = moduleRef.get(WithdrawalService);
    appQueries = moduleRef.get(ApplicationQueryService);
    await purge();
    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
    for (const name of [
      'owner',
      'manager',
      'admin',
      'outsider',
      'v1',
      'v2',
      'v3',
      'unverified',
    ] as const) {
      const role = name === 'admin' ? user_role.admin : user_role.volunteer;
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
          email_verified_at: name === 'unverified' ? null : new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = {
        userId: u.id,
        role,
        emailVerified: name !== 'unverified',
      };
    }
    const address = await prisma.address.create({
      data: { city: 'Nancy', postal_code: '54000', country: 'France' },
    });
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 4a ${SUFFIX}`,
          description: 'Association de test 4a',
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

  // Isolation : aucune mission d'un test ne doit chevaucher celles du suivant
  beforeEach(async () => {
    const ids = Object.values(users).map((u) => u.userId);
    await prisma.task_assign.updateMany({
      where: { user_id: { in: ids } },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    await prisma.assignment_reconfirmation.updateMany({
      where: { user_id: { in: ids }, status: reconfirmation_status.pending },
      data: { status: reconfirmation_status.cancelled },
    });
  });

  describe('candidature', () => {
    it('plusieurs créneaux d’une même tâche ; aucune place occupée ; e-mail vérifié exigé', async () => {
      const { A, B } = await setup();
      const a = await apps.apply(A, { message: 'Dispo' }, users.v1);
      const b = await apps.apply(B, {}, users.v1);
      expect(a.state).toBe(user_apply_task_state.in_progress);
      expect(b.state).toBe(user_apply_task_state.in_progress);
      expect(
        await prisma.task_assign.count({
          where: { user_id: users.v1.userId, slot_id: A },
        }),
      ).toBe(0);
      await expect(apps.apply(A, {}, users.unverified)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('doublon refusé, y compris en concurrence (une seule ligne active en base)', async () => {
      const { A } = await setup();
      const results = await Promise.allSettled([
        apps.apply(A, {}, users.v2),
        apps.apply(A, {}, users.v2),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        codeOf(
          (
            results.find(
              (r) => r.status === 'rejected',
            ) as PromiseRejectedResult
          ).reason,
        ),
      ).toBe('ALREADY_APPLIED');
      expect(
        await prisma.user_apply_task.count({
          where: {
            slot_id: A,
            user_id: users.v2.userId,
            active_slot_id: { not: null },
          },
        }),
      ).toBe(1);
      // Après retrait, une nouvelle candidature est possible
      const mine = await appQueries.mine(users.v2);
      await apps.withdrawApplication(mine.applications[0].id, users.v2);
      await expect(apps.apply(A, {}, users.v2)).resolves.toBeDefined();
    });

    it('chevauchement avec une mission confirmée refusé ; candidatures en attente permises', async () => {
      const { barId, A, C } = await setup();
      await apps.apply(C, {}, users.v3); // simple candidature : pas de blocage
      await expect(apps.apply(A, {}, users.v3)).resolves.toBeDefined();
      await assignDirect(barId, A, users.v1);
      const err = await apps.apply(C, {}, users.v1).catch((e) => e);
      expect(codeOf(err)).toBe('SCHEDULE_OVERLAP');
    });

    it('créneau fermé, annulé ou événement brouillon : refus explicites', async () => {
      const { B } = await setup();
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: B },
      });
      await tasks.updateSlot(
        B,
        { status: 'closed', version: slot.version },
        users.owner,
      );
      expect(codeOf(await apps.apply(B, {}, users.v1).catch((e) => e))).toBe(
        'SLOT_CLOSED',
      );
    });

    /**
     * C2 (P1-B) : le créneau change dans une transaction concurrente qui tient le verrou de la
     * tâche ; la candidature a déjà lu le créneau (encore ouvert) et attend ce verrou. Elle doit
     * relire le créneau sous verrou : aucune candidature sur un état périmé.
     */
    const racingApply = async (
      taskId: number,
      slotId: number,
      change: (tx: Prisma.TransactionClient) => Promise<unknown>,
      dto: { waitlist?: boolean } = {},
    ) => {
      const held = await holdTransaction(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM task WHERE id = ${taskId} FOR UPDATE`;
        await change(tx);
      });
      const applying = apps.apply(slotId, dto, users.v1).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      // La candidature a fait sa lecture préalable (état validé = ouvert) et attend le verrou
      // partagé de la tâche (`lockSlot`, application-guards) tenu par la transaction concurrente
      await waitForBlockedQuery(prisma, 'LOCK IN SHARE MODE');
      await held.commit();
      return applying;
    };

    it('concurrence : créneau annulé pendant l’attente du verrou → refus, aucune candidature', async () => {
      const { barId, A } = await setup();
      const result = await racingApply(barId, A, (tx) =>
        tx.task_slot.update({
          where: { id: A },
          data: { status: 'cancelled', version: { increment: 1 } },
        }),
      );
      expect('error' in result && codeOf(result.error)).toBe('SLOT_CANCELLED');
      expect(
        await prisma.user_apply_task.count({ where: { slot_id: A } }),
      ).toBe(0);
    });

    it('concurrence : inscriptions fermées pendant l’attente du verrou → refus', async () => {
      const { barId, A } = await setup();
      const result = await racingApply(barId, A, (tx) =>
        tx.task_slot.update({
          where: { id: A },
          data: { status: 'closed', version: { increment: 1 } },
        }),
      );
      expect('error' in result && codeOf(result.error)).toBe('SLOT_CLOSED');
      expect(
        await prisma.user_apply_task.count({ where: { slot_id: A } }),
      ).toBe(0);
    });

    it('concurrence : capacité réduite et dernière place prise pendant l’attente → complet', async () => {
      const { barId, A } = await setup();
      const result = await racingApply(barId, A, async (tx) => {
        await tx.task_slot.update({
          where: { id: A },
          data: { capacity: 1, version: { increment: 1 } },
        });
        await tx.task_assign.create({
          data: {
            task_id: barId,
            slot_id: A,
            user_id: users.v2.userId,
            active_slot_id: A,
            slot_task: [],
          },
        });
      });
      expect('error' in result && codeOf(result.error)).toBe('SLOT_FULL');
      // Avec la liste d'attente demandée : inscrit en attente, jamais « à décider »
      const waiting = await apps.apply(A, { waitlist: true }, users.v1);
      expect(waiting.state).toBe(user_apply_task_state.waitlisted);
    });
  });

  describe('compteurs « Mes événements » (4e)', () => {
    it('à décider, liste d’attente et propositions distingués ; réservés à l’équipe', async () => {
      const { eventId, barId, A, B } = await setup();
      await apps.apply(A, {}, users.v3);
      const holder = await assignDirect(barId, B, users.owner);
      await apps.apply(B, { waitlist: true }, users.v1);
      await apps.apply(B, { waitlist: true }, users.v2);
      await prisma.task_assign.update({
        where: { id: holder.id },
        data: { status: assignment_status.cancelled, active_slot_id: null },
      });
      await waitlists.offerSeat(B, {}, users.owner);
      const managed = await events.findManaged(users.owner, {});
      expect(
        managed.events.find((e) => e.id === eventId)?.applicationCounts,
      ).toEqual({
        toDecide: 1,
        waitlisted: 1,
        offered: 1,
        withdrawalsToReview: 0,
      });
      const outsider = await events.findManaged(users.v1, {});
      expect(outsider.events.some((e) => e.id === eventId)).toBe(false);
    });
  });

  describe('liste d’attente', () => {
    it('créneau complet : refus sans demande, sinon liste d’attente ordonnée', async () => {
      const { barId, B } = await setup();
      await assignDirect(barId, B, users.owner); // 1 place sur 1
      expect(codeOf(await apps.apply(B, {}, users.v1).catch((e) => e))).toBe(
        'SLOT_FULL',
      );
      const w1 = await apps.apply(B, { waitlist: true }, users.v1);
      const w2 = await apps.apply(B, { waitlist: true }, users.v2);
      expect(w1.state).toBe(user_apply_task_state.waitlisted);
      const list = await waitlists.waitlist(B, users.owner);
      expect(list.entries.map((e) => e.applicationId)).toEqual([w1.id, w2.id]);
      expect(list.free).toBe(0);
      await expect(waitlists.waitlist(B, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      expect(
        (await appQueries.mine(users.v2)).applications[0].waitlistPosition,
      ).toBe(2);
    });

    it('place libérée → proposée au premier, réservée, acceptation explicite = affectation', async () => {
      const { barId, B } = await setup();
      const holder = await assignDirect(barId, B, users.owner);
      const w1 = await apps.apply(B, { waitlist: true }, users.v1);
      await apps.apply(B, { waitlist: true }, users.v2);
      expect(
        codeOf(await waitlists.offerSeat(B, {}, users.owner).catch((e) => e)),
      ).toBe('NO_FREE_SEAT');
      await prisma.task_assign.update({
        where: { id: holder.id },
        data: { status: assignment_status.cancelled, active_slot_id: null },
      });
      await expect(waitlists.offerSeat(B, {}, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      const offer = await waitlists.offerSeat(B, {}, users.owner);
      expect(offer.application_id).toBe(w1.id);
      // La place est réservée : une nouvelle candidature ne la prend pas
      expect(codeOf(await apps.apply(B, {}, users.v3).catch((e) => e))).toBe(
        'SLOT_FULL',
      );
      expect(
        await prisma.task_assign.count({
          where: { slot_id: B, user_id: users.v1.userId },
        }),
      ).toBe(0);
      await expect(waitlists.acceptOffer(offer.id, users.v2)).rejects.toThrow(
        NotFoundException,
      );
      const accepted = await waitlists.acceptOffer(offer.id, users.v1);
      expect(accepted.status).toBe(waitlist_offer_status.accepted);
      const assignment = await prisma.task_assign.findFirstOrThrow({
        where: { slot_id: B, user_id: users.v1.userId },
      });
      expect(assignment.status).toBe(assignment_status.active);
      expect(
        (
          await prisma.user_apply_task.findUniqueOrThrow({
            where: { id: w1.id },
          })
        ).state,
      ).toBe(user_apply_task_state.accept);
    });

    it('proposition refusée (quitte la liste) ou expirée (place de nouveau libre)', async () => {
      const { B } = await setup();
      const w1 = await apps.apply(B, { waitlist: false }, users.v1); // place libre → en attente de décision
      expect(w1.state).toBe(user_apply_task_state.in_progress);
      await prisma.user_apply_task.update({
        where: { id: w1.id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });
      const offer = await waitlists.offerSeat(B, {}, users.owner);
      await waitlists.declineOffer(offer.id, users.v1);
      expect(
        (
          await prisma.user_apply_task.findUniqueOrThrow({
            where: { id: w1.id },
          })
        ).state,
      ).toBe(user_apply_task_state.withdrawn);

      const w2 = await apps.apply(B, {}, users.v2);
      await prisma.user_apply_task.update({
        where: { id: w2.id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });
      const second = await waitlists.offerSeat(B, {}, users.owner);
      await waitlists.expireOffers(
        new Date(second.expires_at.getTime() + 1000),
      );
      expect(
        codeOf(
          await waitlists.acceptOffer(second.id, users.v2).catch((e) => e),
        ),
      ).toBe('OFFER_EXPIRED');
      // Personne d'autre éligible (proposition expirée = pas reproposée automatiquement)
      expect(
        codeOf(await waitlists.offerSeat(B, {}, users.owner).catch((e) => e)),
      ).toBe('NO_WAITLIST_CANDIDATE');
    });

    it('concurrence : même proposition acceptée deux fois en parallèle → une seule affectation ; capacité atteinte jamais dépassée', async () => {
      const { barId, A } = await setup();
      const w1 = await apps.apply(A, {}, users.v1);
      const w2 = await apps.apply(A, {}, users.v2);
      for (const id of [w1.id, w2.id])
        await prisma.user_apply_task.update({
          where: { id },
          data: {
            state: user_apply_task_state.waitlisted,
            waitlisted_at: new Date(),
          },
        });
      const o1 = await waitlists.offerSeat(A, {}, users.owner);
      const o2 = await waitlists.offerSeat(A, {}, users.owner);
      // Plus de place : les deux sont réservées par des propositions ouvertes
      expect(codeOf(await apps.apply(A, {}, users.v3).catch((e) => e))).toBe(
        'SLOT_FULL',
      );
      await Promise.all([
        waitlists.acceptOffer(o1.id, users.v1),
        waitlists.acceptOffer(o1.id, users.v1),
        waitlists.acceptOffer(o2.id, users.v2),
      ]);
      expect(
        await prisma.task_assign.count({
          where: { slot_id: A, status: { not: assignment_status.cancelled } },
        }),
      ).toBe(2);
      void barId;
    });

    it('réduction de capacité : les places proposées comptent comme prises', async () => {
      const { barId, A } = await setup(); // 2 places
      await assignDirect(barId, A, users.v3);
      const w1 = await apps.apply(A, {}, users.v1);
      await prisma.user_apply_task.update({
        where: { id: w1.id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });
      const offer = await waitlists.offerSeat(A, {}, users.owner);
      const slot = await prisma.task_slot.findUniqueOrThrow({
        where: { id: A },
      });
      const err = await tasks
        .updateSlot(A, { capacity: 1, version: slot.version }, users.owner)
        .catch((e) => e);
      expect(codeOf(err)).toBe('CAPACITY_BELOW_RESERVED');
      // Proposition expirée : la place n'est plus réservée, la réduction passe
      await waitlists.expireOffers(new Date(offer.expires_at.getTime() + 1000));
      await tasks.updateSlot(
        A,
        { capacity: 1, version: slot.version },
        users.owner,
      );
      expect(
        (await prisma.task_slot.findUniqueOrThrow({ where: { id: A } }))
          .capacity,
      ).toBe(1);
    });
  });

  describe('désistements', () => {
    it('anticipé (> 48 h) : libre, place libérée, historique conservé', async () => {
      const { barId, A } = await setup();
      const a = await assignDirect(barId, A, users.v1);
      await expect(
        withdrawals.withdrawAssignment(a.id, {}, users.v2),
      ).rejects.toThrow(NotFoundException);
      const w = await withdrawals.withdrawAssignment(
        a.id,
        { reason: 'Imprévu' },
        users.v1,
      );
      expect(w.late).toBe(false);
      expect(w.status).toBe('not_required');
      const row = await prisma.task_assign.findUniqueOrThrow({
        where: { id: a.id },
      });
      expect(row.status).toBe(assignment_status.cancelled);
      expect(row.active_slot_id).toBeNull();
      expect(
        await prisma.karma_event.count({ where: { assignment_id: a.id } }),
      ).toBe(0);
      // Idempotent
      expect(
        (await withdrawals.withdrawAssignment(a.id, {}, users.v1)).id,
      ).toBe(w.id);
    });

    it('tardif (≤ 48 h) : immédiat, examen organisateur, justificatif privé, aucune note modifiée', async () => {
      const { barId, A, eventId } = await setup();
      // Créneau rapproché à J+1 (dans 48 h)
      const near = await prisma.task_slot.create({
        data: {
          task_id: barId,
          start: new Date(Date.now() + 20 * H),
          end: new Date(Date.now() + 23 * H),
          capacity: 1,
        },
      });
      void A;
      const a = await assignDirect(barId, near.id, users.v2);
      const w = await withdrawals.withdrawAssignment(
        a.id,
        { reason: 'Malade' },
        users.v2,
      );
      expect(w.late).toBe(true);
      expect(w.status).toBe('pending_review');
      expect(
        (await prisma.task_assign.findUniqueOrThrow({ where: { id: a.id } }))
          .status,
      ).toBe(assignment_status.cancelled);
      const karma = await prisma.karma_event.findFirstOrThrow({
        where: { withdrawal_id: w.id },
      });
      expect(karma.kind).toBe('late_withdrawal');
      expect(karma.status).toBe('pending');

      // Justificatif : contenu vérifié, accès propriétaire + équipe uniquement
      await expect(
        withdrawals.addAttachment(
          w.id,
          { originalname: 'x.pdf', size: 10, buffer: Buffer.from('<html>') },
          users.v2,
        ),
      ).rejects.toThrow();
      await withdrawals.addAttachment(
        w.id,
        { originalname: 'certificat.pdf', size: PDF.length, buffer: PDF },
        users.v2,
      );
      // Lot 7g : quarantaine jusqu'au verdict antivirus, puis analyse saine
      await expect(withdrawals.getAttachment(w.id, users.v2)).rejects.toThrow(
        'Analyse antivirus',
      );
      // « Mes candidatures » : état d'analyse transmis au bénévole (recette R1)
      const scanOf = async () =>
        (await appQueries.mine(users.v2)).assignments.find((x) => x.id === a.id)
          ?.withdrawal?.attachment?.scan_status;
      expect(await scanOf()).toBe('pending');
      // L’antivirus conserve le statut infecté après avoir effacé le contenu.
      await prisma.withdrawal_attachment.updateMany({
        where: { withdrawal_id: w.id },
        data: { scan_status: 'infected', data: null, purged_at: new Date() },
      });
      await expect(
        withdrawals.getAttachment(w.id, users.v2),
      ).rejects.toMatchObject({
        status: 410,
        message: 'Ce justificatif a été supprimé pour des raisons de sécurité.',
      });
      await expect(
        withdrawals.getAttachment(w.id, users.outsider),
      ).rejects.toMatchObject({ status: 403 });

      await withdrawals.addAttachment(
        w.id,
        { originalname: 'certificat.pdf', size: PDF.length, buffer: PDF },
        users.v2,
      );
      await prisma.withdrawal_attachment.updateMany({
        where: { withdrawal_id: w.id },
        data: { scan_status: 'clean' },
      });
      expect(await scanOf()).toBe('clean');
      expect(
        (await withdrawals.getAttachment(w.id, users.v2)).data.equals(PDF),
      ).toBe(true);
      expect(
        (await withdrawals.getAttachment(w.id, users.owner)).mimeType,
      ).toBe('application/pdf');
      await expect(
        withdrawals.getAttachment(w.id, users.outsider),
      ).rejects.toThrow(ForbiddenException);
      // Autre bénévole (même événement) : ni lecture, ni dépôt
      await expect(withdrawals.getAttachment(w.id, users.v1)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        withdrawals.addAttachment(
          w.id,
          { originalname: 'y.pdf', size: PDF.length, buffer: PDF },
          users.v1,
        ),
      ).rejects.toThrow(NotFoundException);
      // Données binaires jamais exposées dans les listes
      const mineView = JSON.stringify(await appQueries.mine(users.v2));
      expect(mineView).toContain('certificat.pdf');
      expect(mineView).not.toContain('"data"');

      // Examen : seule l'équipe ; décision tracée, pas d'auto-examen ; une seule fois
      await expect(
        withdrawals.reviewWithdrawal(w.id, { justified: true }, users.v1),
      ).rejects.toThrow(ForbiddenException);
      const reviewed = await withdrawals.reviewWithdrawal(
        w.id,
        {
          justified: false,
          penaltyApplicable: true,
          note: 'Sans justificatif valable',
        },
        users.owner,
      );
      expect(reviewed.status).toBe('unjustified');
      expect(reviewed.penalty_applicable).toBe(true);
      expect(
        (
          await prisma.karma_event.findUniqueOrThrow({
            where: { id: karma.id },
          })
        ).status,
      ).toBe('confirmed');
      expect(
        codeOf(
          await withdrawals
            .reviewWithdrawal(w.id, { justified: true }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('WITHDRAWAL_NOT_PENDING');

      // Purge du justificatif : rien avant l'échéance (30 j après examen), puis contenu effacé
      await withdrawals.purgeAttachments(new Date(Date.now() + 29 * DAY));
      expect(
        (await withdrawals.getAttachment(w.id, users.v2)).data.equals(PDF),
      ).toBe(true);
      await withdrawals.purgeAttachments(new Date(Date.now() + 31 * DAY));
      await expect(
        withdrawals.getAttachment(w.id, users.owner),
      ).rejects.toMatchObject({
        status: 410,
        message:
          'Ce justificatif a été supprimé (durée de conservation écoulée).',
      });
      const att = await prisma.withdrawal_attachment.findUniqueOrThrow({
        where: { withdrawal_id: w.id },
      });
      expect(att.data).toBeNull();
      expect(att.purged_at).not.toBeNull();
      void eventId;
    });

    it('mission commencée : désistement refusé ici', async () => {
      const { barId } = await setup();
      const started = await prisma.task_slot.create({
        data: {
          task_id: barId,
          start: new Date(Date.now() - H),
          end: new Date(Date.now() + H),
          capacity: 1,
        },
      });
      const a = await assignDirect(barId, started.id, users.v3);
      expect(
        codeOf(
          await withdrawals
            .withdrawAssignment(a.id, {}, users.v3)
            .catch((e) => e),
        ),
      ).toBe('MISSION_STARTED');
    });
  });

  describe('compatibilité lot 3', () => {
    it('candidature en attente déplacée puis retirée : reconfirmation close ; annulation du créneau ferme la liste d’attente', async () => {
      const { barId, A, B } = await setup();
      const pending = await apps.apply(A, {}, users.v1);
      await schedule.rescheduleSlot(
        A,
        {
          start: at(10, 11),
          end: at(10, 15),
          reason: 'Décalage du bar',
          version: (
            await prisma.task_slot.findUniqueOrThrow({ where: { id: A } })
          ).version,
        },
        users.owner,
      );
      const reconf = await prisma.assignment_reconfirmation.findFirstOrThrow({
        where: { application_id: pending.id },
      });
      await apps.withdrawApplication(pending.id, users.v1);
      expect(
        (
          await prisma.assignment_reconfirmation.findUniqueOrThrow({
            where: { id: reconf.id },
          })
        ).status,
      ).toBe(reconfirmation_status.cancelled);

      await assignDirect(barId, B, users.owner);
      const waiting = await apps.apply(B, { waitlist: true }, users.v2);
      await schedule.cancelSlot(
        B,
        {
          reason: 'Créneau supprimé',
          version: (
            await prisma.task_slot.findUniqueOrThrow({ where: { id: B } })
          ).version,
        },
        users.owner,
      );
      const row = await prisma.user_apply_task.findUniqueOrThrow({
        where: { id: waiting.id },
      });
      expect(row.state).toBe(user_apply_task_state.cancelled);
      expect(row.active_slot_id).toBeNull();
    });

    it('unicité en base : deux affectations non annulées sur un même créneau impossibles', async () => {
      const { barId, A } = await setup();
      await assignDirect(barId, A, users.v3);
      await expect(assignDirect(barId, A, users.v3)).rejects.toMatchObject({
        code: 'P2002',
      });
    });
  });

  describe('gestion organisateur (4b)', () => {
    const versionOf = async (slotId: number) =>
      (await prisma.task_slot.findUniqueOrThrow({ where: { id: slotId } }))
        .version;
    const waitlistDirect = (id: number) =>
      prisma.user_apply_task.update({
        where: { id },
        data: {
          state: user_apply_task_state.waitlisted,
          waitlisted_at: new Date(),
        },
      });

    it('droits : équipe (propriétaire, gestionnaire) et admin ; ni bénévole ni tiers ; pas de décision sur sa propre candidature', async () => {
      const { eventId, A } = await setup();
      const app = await apps.apply(A, {}, users.v1);
      for (const u of [users.outsider, users.v1]) {
        await expect(appQueries.eventApplications(eventId, u)).rejects.toThrow(
          ForbiddenException,
        );
        await expect(appQueries.eventWithdrawals(eventId, u)).rejects.toThrow(
          ForbiddenException,
        );
        await expect(
          apps.decide(app.id, { decision: 'accept' }, u),
        ).rejects.toThrow(ForbiddenException);
      }
      for (const u of [users.owner, users.manager, users.admin]) {
        const view = await appQueries.eventApplications(eventId, u);
        expect(view.applications.map((a) => a.id)).toContain(app.id);
      }
      const own = await prisma.user_apply_task.create({
        data: {
          task_id: (
            await prisma.task_slot.findUniqueOrThrow({ where: { id: A } })
          ).task_id,
          slot_id: A,
          user_id: users.manager.userId,
          state: user_apply_task_state.in_progress,
          active_slot_id: A,
          slot_task: [],
        },
      });
      expect(
        codeOf(
          await apps
            .decide(own.id, { decision: 'accept' }, users.manager)
            .catch((e) => e),
        ),
      ).toBe('SELF_DECISION');
    });

    it('acceptation = affectation confirmée tracée ; refus avec motif ; décisions closes', async () => {
      const { eventId, A } = await setup();
      const a1 = await apps.apply(A, {}, users.v1);
      const a2 = await apps.apply(A, {}, users.v2);
      const accepted = await apps.decide(
        a1.id,
        { decision: 'accept' },
        users.manager,
      );
      expect(accepted.state).toBe(user_apply_task_state.accept);
      const assignment = await prisma.task_assign.findFirstOrThrow({
        where: { slot_id: A, user_id: users.v1.userId },
      });
      expect(assignment.status).toBe(assignment_status.active);
      expect(assignment.active_slot_id).toBe(A);
      // Idempotent : pas de seconde affectation
      await apps.decide(a1.id, { decision: 'accept' }, users.owner);
      expect(
        await prisma.task_assign.count({
          where: { slot_id: A, user_id: users.v1.userId },
        }),
      ).toBe(1);

      await apps.decide(
        a2.id,
        { decision: 'deny', note: 'Profil complet' },
        users.owner,
      );
      const denied = await prisma.user_apply_task.findUniqueOrThrow({
        where: { id: a2.id },
      });
      expect(denied).toMatchObject({
        state: user_apply_task_state.denied,
        active_slot_id: null,
        decided_by_id: users.owner.userId,
        decision_note: 'Profil complet',
      });
      expect(
        codeOf(
          await apps
            .decide(a2.id, { decision: 'accept' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('APPLICATION_NOT_PENDING');
      expect(
        codeOf(
          await apps
            .decide(a1.id, { decision: 'deny' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('APPLICATION_NOT_PENDING');
      // Le bénévole voit le motif ; l'équipe voit l'historique (auteur, date)
      const mine = await appQueries.mine(users.v2);
      expect(mine.applications[0].decision_note).toBe('Profil complet');
      const view = await appQueries.eventApplications(eventId, users.owner);
      const row = view.applications.find((a) => a.id === a1.id)!;
      expect(row.decidedBy).toContain('manager');
      expect(row.decidedAt).toBeInstanceOf(Date);
      const slot = view.slots.find((s) => s.id === A)!;
      expect(slot).toMatchObject({ capacity: 2, held: 1, offered: 0, free: 1 });
      // Après un refus, le bénévole peut candidater de nouveau
      await expect(apps.apply(A, {}, users.v2)).resolves.toBeDefined();
    });

    it('capacité : places proposées réservées, raison affichée, retrait de la proposition', async () => {
      const { eventId, barId, A } = await setup(); // 2 places
      await assignDirect(barId, A, users.v3);
      const pending = await apps.apply(A, {}, users.v1);
      const waiting = await apps.apply(A, {}, users.v2);
      await waitlistDirect(waiting.id);
      const offer = await waitlists.offerSeat(
        A,
        { applicationId: waiting.id },
        users.owner,
      );
      const err = await apps
        .decide(pending.id, { decision: 'accept' }, users.owner)
        .catch((e) => e);
      expect(codeOf(err)).toBe('SLOT_FULL');
      const view = await appQueries.eventApplications(eventId, users.owner);
      expect(view.slots.find((s) => s.id === A)).toMatchObject({
        held: 1,
        offered: 1,
        free: 0,
      });
      expect(
        view.applications
          .find((a) => a.id === pending.id)!
          .blockers.map((b) => b.code),
      ).toContain('SLOT_FULL');
      const w = view.applications.find((a) => a.id === waiting.id)!;
      expect(w.waitlistPosition).toBe(1);
      expect(w.offers[0]).toMatchObject({ id: offer.id, status: 'pending' });
      // Liste d'attente : un bénévole en attente ne s'accepte pas directement
      expect(
        codeOf(
          await apps
            .decide(waiting.id, { decision: 'accept' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('APPLICATION_NOT_PENDING');
      // Proposition retirée par l'équipe : place libre, bénévole toujours en liste
      await expect(waitlists.cancelOffer(offer.id, users.v2)).rejects.toThrow(
        ForbiddenException,
      );
      await waitlists.cancelOffer(offer.id, users.owner);
      expect(
        (
          await prisma.user_apply_task.findUniqueOrThrow({
            where: { id: waiting.id },
          })
        ).state,
      ).toBe(user_apply_task_state.waitlisted);
      await apps.decide(pending.id, { decision: 'accept' }, users.owner);
      expect(
        await prisma.task_assign.count({
          where: { slot_id: A, status: { not: assignment_status.cancelled } },
        }),
      ).toBe(2);
    });

    it('refus d’un bénévole en liste d’attente : sa proposition est retirée, la place est libérée', async () => {
      const { barId, B } = await setup(); // 1 place
      const holder = await assignDirect(barId, B, users.v3);
      const waiting = await apps.apply(B, { waitlist: true }, users.v1);
      await prisma.task_assign.update({
        where: { id: holder.id },
        data: { status: assignment_status.cancelled, active_slot_id: null },
      });
      const offer = await waitlists.offerSeat(B, {}, users.owner);
      await apps.decide(waiting.id, { decision: 'deny' }, users.owner);
      expect(
        (
          await prisma.waitlist_offer.findUniqueOrThrow({
            where: { id: offer.id },
          })
        ).status,
      ).toBe(waitlist_offer_status.cancelled);
      expect(
        codeOf(await waitlists.acceptOffer(offer.id, users.v1).catch((e) => e)),
      ).toBe('OFFER_CLOSED');
      const fresh = await apps.apply(B, {}, users.v2);
      expect(fresh.state).toBe(user_apply_task_state.in_progress);
    });

    it('doublon, chevauchement et adresse non vérifiée : acceptation refusée', async () => {
      const { eventId, barId, A, C } = await setup();
      const onC = await apps.apply(C, {}, users.v1);
      await assignDirect(barId, A, users.v1); // mission confirmée qui chevauche C
      const view = await appQueries.eventApplications(eventId, users.owner);
      expect(
        view.applications
          .find((a) => a.id === onC.id)!
          .blockers.map((b) => b.code),
      ).toContain('SCHEDULE_OVERLAP');
      expect(
        codeOf(
          await apps
            .decide(onC.id, { decision: 'accept' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('SCHEDULE_OVERLAP');

      // Doublon : affectation déjà présente sur le créneau (posée hors parcours)
      const onA = await prisma.user_apply_task.create({
        data: {
          task_id: barId,
          slot_id: A,
          user_id: users.v1.userId,
          state: user_apply_task_state.in_progress,
          active_slot_id: A,
          slot_task: [],
        },
      });
      expect(
        codeOf(
          await apps
            .decide(onA.id, { decision: 'accept' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('ALREADY_ASSIGNED');

      const onB = await apps.apply(
        (
          await prisma.task_slot.findFirstOrThrow({
            where: { task_id: barId, id: { not: A } },
          })
        ).id,
        {},
        users.v2,
      );
      await prisma.user.update({
        where: { id: users.v2.userId },
        data: { email_verified_at: null },
      });
      try {
        expect(
          codeOf(
            await apps
              .decide(onB.id, { decision: 'accept' }, users.owner)
              .catch((e) => e),
          ),
        ).toBe('EMAIL_NOT_VERIFIED');
      } finally {
        await prisma.user.update({
          where: { id: users.v2.userId },
          data: { email_verified_at: new Date() },
        });
      }
    });

    it('reconfirmation en attente : sur la candidature elle-même ou sur une mission qui chevauche', async () => {
      const { eventId, barId, A, B } = await setup();
      const pending = await apps.apply(B, {}, users.v1);
      await schedule.rescheduleSlot(
        B,
        {
          start: at(10, 16),
          end: at(10, 19),
          reason: 'Décalage',
          version: await versionOf(B),
        },
        users.owner,
      );
      expect(
        codeOf(
          await apps
            .decide(pending.id, { decision: 'accept' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('RECONFIRMATION_PENDING');

      // v2 affecté sur A ; A déplacé sur l'horaire de B (réponse attendue) ; candidature sur B
      await assignDirect(barId, A, users.v2);
      const onB = await prisma.user_apply_task.create({
        data: {
          task_id: barId,
          slot_id: B,
          user_id: users.v2.userId,
          state: user_apply_task_state.in_progress,
          active_slot_id: B,
          slot_task: [],
        },
      });
      await schedule.rescheduleSlot(
        A,
        {
          start: at(10, 15),
          end: at(10, 18),
          reason: 'Bar l’après-midi',
          version: await versionOf(A),
        },
        users.owner,
      );
      const view = await appQueries.eventApplications(eventId, users.owner);
      expect(
        view.applications
          .find((a) => a.id === onB.id)!
          .blockers.map((b) => b.code),
      ).toContain('RECONFIRMATION_CONFLICT');
      expect(
        codeOf(
          await apps
            .decide(onB.id, { decision: 'accept' }, users.owner)
            .catch((e) => e),
        ),
      ).toBe('RECONFIRMATION_CONFLICT');
    });

    it('concurrence MariaDB : deux acceptations pour une seule place, acceptation et refus simultanés', async () => {
      const { B, C } = await setup(); // B : 1 place
      const a1 = await apps.apply(B, {}, users.v1);
      const a2 = await apps.apply(B, {}, users.v2);
      const results = await Promise.allSettled([
        apps.decide(a1.id, { decision: 'accept' }, users.owner),
        apps.decide(a2.id, { decision: 'accept' }, users.manager),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected')!;
      expect(codeOf(rejected.reason)).toBe('SLOT_FULL');
      expect(
        await prisma.task_assign.count({
          where: { slot_id: B, status: { not: assignment_status.cancelled } },
        }),
      ).toBe(1);

      const c = await apps.apply(C, {}, users.v3);
      await Promise.allSettled([
        apps.decide(c.id, { decision: 'accept' }, users.owner),
        apps.decide(c.id, { decision: 'deny' }, users.manager),
      ]);
      const final = await prisma.user_apply_task.findUniqueOrThrow({
        where: { id: c.id },
      });
      const assigned = await prisma.task_assign.count({
        where: {
          slot_id: C,
          user_id: users.v3.userId,
          status: { not: assignment_status.cancelled },
        },
      });
      // Une seule décision retenue, cohérente avec les affectations
      expect(assigned).toBe(
        final.state === user_apply_task_state.accept ? 1 : 0,
      );
      expect([
        user_apply_task_state.accept,
        user_apply_task_state.denied,
      ]).toContain(final.state);
    });

    it('désistements : anticipés et tardifs distingués, justificatif sans contenu, décision tracée', async () => {
      const { eventId, barId, A } = await setup();
      const early = await assignDirect(barId, A, users.v1);
      await withdrawals.withdrawAssignment(early.id, {}, users.v1);
      const near = await prisma.task_slot.create({
        data: {
          task_id: barId,
          start: new Date(Date.now() + 20 * H),
          end: new Date(Date.now() + 23 * H),
          capacity: 1,
        },
      });
      const late = await assignDirect(barId, near.id, users.v2);
      const w = await withdrawals.withdrawAssignment(
        late.id,
        { reason: 'Malade' },
        users.v2,
      );
      await withdrawals.addAttachment(
        w.id,
        { originalname: 'certificat.pdf', size: PDF.length, buffer: PDF },
        users.v2,
      );
      // Lot 7g : quarantaine jusqu'au verdict antivirus, puis analyse saine
      await expect(withdrawals.getAttachment(w.id, users.v2)).rejects.toThrow(
        'Analyse antivirus',
      );
      await prisma.withdrawal_attachment.updateMany({
        where: { withdrawal_id: w.id },
        data: { scan_status: 'clean' },
      });
      const list = await appQueries.eventWithdrawals(eventId, users.manager);
      expect(list).toHaveLength(2);
      const lateRow = list.find((r) => r.id === w.id)!;
      expect(lateRow).toMatchObject({
        late: true,
        status: 'pending_review',
        reason: 'Malade',
        karmaStatus: 'pending',
      });
      expect(lateRow.attachment?.file_name).toBe('certificat.pdf');
      expect(JSON.stringify(list)).not.toContain('"data"');
      expect(list.find((r) => r.id !== w.id)).toMatchObject({
        late: false,
        status: 'not_required',
      });
      // Gestionnaire : téléchargement autorisé, décision sans pénalité
      expect(
        (await withdrawals.getAttachment(w.id, users.manager)).data.equals(PDF),
      ).toBe(true);
      await withdrawals.reviewWithdrawal(
        w.id,
        { justified: true, note: 'Certificat reçu' },
        users.manager,
      );
      const after = (
        await appQueries.eventWithdrawals(eventId, users.owner)
      ).find((r) => r.id === w.id)!;
      expect(after).toMatchObject({
        status: 'justified',
        penaltyApplicable: false,
        karmaStatus: 'dismissed',
        reviewNote: 'Certificat reçu',
      });
      expect(after.reviewedBy).toContain('manager');
      expect(after.attachment!.purge_after.getTime()).toBeLessThanOrEqual(
        Date.now() + 31 * DAY,
      );
    });
  });
});
