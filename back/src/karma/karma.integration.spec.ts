/**
 * Lot 6a — moteur de karma : attribution après pointage, une récompense par événement, durée
 * sans effet, remplacement tardif, absences et désistements, corrections compensées, bornes,
 * idempotence et concurrence, karma associatif (clôture, annulation, événement fictif,
 * correction, rattrapage, transfert), permissions et confidentialité.
 * Base benevolink_test, vrais services et Prisma ; créneaux posés directement en base (passés).
 */
import { Test } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_status,
  organization_status,
  task_status,
  task_type,
  user_role,
  withdrawal_status,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AttendanceService } from 'src/attendance/attendance.service';
import { ApplicationService } from 'src/application/application.service';
import { WaitlistService } from 'src/application/waitlist.service';
import { WithdrawalService } from 'src/application/withdrawal.service';
import { ApplicationQueryService } from 'src/application/application-query.service';
import { readCommitted } from 'src/utils/transactions';
import { replayLedger } from './karma-rules';
import { KarmaService } from './karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

jest.setTimeout(60_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.6a.${SUFFIX}@test.fr`;
const H = 3_600_000;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);

type Who = 'owner' | 'manager' | 'admin' | 'outsider' | 'v1' | 'v2' | 'heir';

describe('Moteur de karma (intégration)', () => {
  let prisma: PrismaService;
  let attendance: AttendanceService;
  let withdrawals: WithdrawalService;
  let appQueries: ApplicationQueryService;
  let karma: KarmaService;
  let orgId: number;
  let addressId: number;
  const users: Record<Who, AuthUser> = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.6a.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { name: { startsWith: 'Asso 6a ' } },
      select: { id: true, address_id: true },
    });
    const orgIds = orgs.map((o) => o.id);
    const evts = (
      await prisma.event.findMany({
        where: { organization_id: { in: orgIds } },
        select: { id: true },
      })
    ).map((e) => e.id);
    const taskWhere = { task: { event_id: { in: evts } } };
    await prisma.karma_account.deleteMany({
      where: {
        OR: [{ user_id: { in: ids } }, { organization_id: { in: orgIds } }],
      },
    });
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.assignment_withdrawal.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.attendance_record.updateMany({
      where: { assignment: taskWhere },
      data: { correction_of_id: null },
    });
    await prisma.attendance_record.deleteMany({
      where: { assignment: taskWhere },
    });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({
      where: { task: { event_id: { in: evts } } },
    });
    await prisma.task.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.event_status_history.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.karma_sync.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.event.deleteMany({ where: { id: { in: evts } } });
    await prisma.organization_manager.deleteMany({
      where: { organization_id: { in: orgIds } },
    });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.address.deleteMany({
      where: { id: { in: orgs.map((o) => o.address_id) } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  /** Événement en cours, une tâche, des créneaux passés (début/fin en heures écoulées). */
  const scenario = async (
    slots: [number, number][],
    organizationId = orgId,
  ) => {
    const event = await prisma.event.create({
      data: {
        name: `Événement 6a ${Math.random()}`,
        description: 'Test 6a',
        address_id: addressId,
        organization_id: organizationId,
        status: event_status.in_progress,
        start: ago(30),
        end: ago(-10),
      },
    });
    const task = await prisma.task.create({
      data: {
        name: 'Accueil',
        description: 'Accueil du public',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 10,
        start: ago(30),
        end: ago(1),
        event_id: event.id,
        slot_task: [],
      },
    });
    const created: Awaited<ReturnType<typeof prisma.task_slot.create>>[] = [];
    for (const [s, e] of slots)
      created.push(
        await prisma.task_slot.create({
          data: { task_id: task.id, start: ago(s), end: ago(e), capacity: 5 },
        }),
      );
    const assign = (slotId: number, user: AuthUser) =>
      prisma.task_assign.create({
        data: {
          task_id: task.id,
          slot_id: slotId,
          user_id: user.userId,
          active_slot_id: slotId,
          slot_task: [],
        },
      });
    return { eventId: event.id, taskId: task.id, slots: created, assign };
  };

  const present = (
    assignmentId: number,
    expectedRecordId: number | null = null,
  ) =>
    attendance.record(
      assignmentId,
      {
        outcome: 'present',
        expectedRecordId,
        ...(expectedRecordId ? { correctionReason: 'Correction' } : {}),
      },
      users.owner,
    );
  const absent = (
    assignmentId: number,
    absenceStatus: 'pending' | 'justified' | 'unjustified',
    expectedRecordId: number | null = null,
  ) =>
    attendance.record(
      assignmentId,
      {
        outcome: 'absent',
        absenceStatus,
        expectedRecordId,
        ...(expectedRecordId ? { correctionReason: 'Correction' } : {}),
      },
      users.owner,
    );
  const balanceOf = async (user: AuthUser) => (await karma.mine(user)).balance;
  const entriesOf = (where: { user_id?: number; organization_id?: number }) =>
    prisma.karma_entry.findMany({
      where: { account: where },
      orderBy: { id: 'asc' },
    });
  /** Clôture comme `EventService.close` : demande persistante dans la transaction, puis traitement. */
  const closeEvent = async (
    eventId: number,
    process = true,
    closedAt = new Date(),
  ) => {
    await readCommitted(prisma, async (tx) => {
      await tx.event.update({
        where: { id: eventId },
        data: { status: event_status.end, closed_at: closedAt },
      });
      await karma.requestOrganizationSync(tx, eventId);
    });
    if (process) await karma.processOrganizationSync(eventId);
  };
  const syncOf = (eventId: number) =>
    prisma.karma_sync.findUnique({ where: { event_id: eventId } });
  /** Synthèse d'un historique antérieur (solde de départ) : une attribution en vigueur. */
  const seedBalance = async (user: AuthUser, amount: number) => {
    const account = await prisma.karma_account.create({
      data: { user_id: user.userId, balance: 100 + amount },
    });
    await prisma.karma_entry.create({
      data: {
        account_id: account.id,
        origin: 'participation',
        subject_id: -user.userId,
        seq: 1,
        operation: 'grant',
        amount,
        applied: amount,
        balance_after: 100 + amount,
        scale_version: 1,
      },
    });
  };
  /** Chaque test part d'un état vierge : comptes et faits des tests précédents retirés. */
  const resetKarma = async () => {
    const ids = Object.values(users).map((u) => u.userId);
    await prisma.karma_account.deleteMany({
      where: { OR: [{ user_id: { in: ids } }, { organization_id: orgId }] },
    });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttendanceService,
        RewardSyncService,
        ApplicationService,
        WaitlistService,
        WithdrawalService,
        ApplicationQueryService,
        KarmaService,
        BadgeService,
        ReviewService,
        ResourceAccessService,
        PrismaService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    attendance = moduleRef.get(AttendanceService);
    withdrawals = moduleRef.get(WithdrawalService);
    appQueries = moduleRef.get(ApplicationQueryService);
    karma = moduleRef.get(KarmaService);
    await purge();
    for (const name of [
      'owner',
      'manager',
      'admin',
      'outsider',
      'v1',
      'v2',
      'heir',
    ] as const) {
      const role = name === 'admin' ? user_role.admin : user_role.volunteer;
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
          email_verified_at: new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = { userId: u.id, role, emailVerified: true };
    }
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 6a ${SUFFIX}`,
          description: 'Association de test 6a',
          user_id: users.owner.userId,
          address_id: addressId,
        },
      })
    ).id;
    await prisma.organization_manager.create({
      data: { organization_id: orgId, user_id: users.manager.userId },
    });
  });

  beforeEach(() => resetKarma());

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  it('capital initial sans compte ; présence confirmée : +10, historique sans motif', async () => {
    expect(await karma.mine(users.v1)).toMatchObject({
      balance: 100,
      scale: {
        initial: 100,
        min: 0,
        max: 200,
        version: 1,
        rules: {
          participation: 10,
          lateReplacement: 5,
          lateWithdrawal: -5,
          noShow: -15,
        },
      },
    });
    const { eventId, slots, assign } = await scenario([[6, 2]]);
    await present((await assign(slots[0].id, users.v1)).id);
    expect(await balanceOf(users.v1)).toBe(110);
    const history = await karma.myHistory(users.v1, {});
    expect(history.items).toEqual([
      expect.objectContaining({
        origin: 'participation',
        operation: 'grant',
        amount: 10,
        applied: 10,
        balanceAfter: 110,
        reason: null,
        event: { id: eventId, name: expect.any(String) as string },
      }),
    ]);
    expect(Object.keys(history.items[0]).sort()).toEqual(
      [
        'amount',
        'applied',
        'balanceAfter',
        'createdAt',
        'event',
        'id',
        'operation',
        'origin',
        'reason',
        'scaleVersion',
      ].sort(),
    );
    // Simple affectation, candidature ou absence « à examiner » : rien
    const other = await scenario([[6, 2]]);
    await absent(
      (await other.assign(other.slots[0].id, users.v1)).id,
      'pending',
    );
    expect(await balanceOf(users.v1)).toBe(110);
  });

  it('plusieurs tâches/créneaux d’un même événement : une seule récompense ; durée sans effet', async () => {
    // Créneaux de 1 h et de 10 h sur le même événement
    const { slots, assign } = await scenario([
      [12, 11],
      [11, 1],
    ]);
    await present((await assign(slots[0].id, users.v1)).id);
    await present((await assign(slots[1].id, users.v1)).id);
    expect(await balanceOf(users.v1)).toBe(110);
    // Événements distincts : 1 h ou 10 h valent pareil
    const short = await scenario([[3, 2]]);
    const long = await scenario([[12, 2]]);
    await present((await short.assign(short.slots[0].id, users.v2)).id);
    const afterShort = await balanceOf(users.v2);
    await present((await long.assign(long.slots[0].id, users.v2)).id);
    expect(afterShort - 100).toBe(10);
    expect((await balanceOf(users.v2)) - afterShort).toBe(10);
    expect(
      (await entriesOf({ user_id: users.v1.userId })).filter(
        (e) => e.origin === 'participation',
      ),
    ).toHaveLength(1);
  });

  it('remplacement tardif réalisé : +5 une fois par événement ; non réalisé : 0', async () => {
    const { slots, assign } = await scenario([
      [6, 4],
      [4, 2],
    ]);
    const a1 = await assign(slots[0].id, users.v1);
    const a2 = await assign(slots[1].id, users.v1);
    for (const a of [a1, a2])
      await prisma.karma_event.create({
        data: {
          user_id: users.v1.userId,
          kind: 'late_replacement',
          slot_id: a.slot_id!,
          assignment_id: a.id,
        },
      });
    await present(a1.id);
    await present(a2.id);
    expect(await balanceOf(users.v1)).toBe(115);
    const bonus = (await entriesOf({ user_id: users.v1.userId })).filter(
      (e) => e.origin === 'late_replacement',
    );
    expect(bonus).toHaveLength(1);
    // Remplaçant absent : ni participation ni bonus
    const other = await scenario([[6, 2]]);
    const b = await other.assign(other.slots[0].id, users.v2);
    await prisma.karma_event.create({
      data: {
        user_id: users.v2.userId,
        kind: 'late_replacement',
        slot_id: b.slot_id!,
        assignment_id: b.id,
      },
    });
    await absent(b.id, 'justified');
    expect(await balanceOf(users.v2)).toBe(100);
  });

  it('absences : justifiée 0, injustifiée −15 ; correction compensée sans double sanction', async () => {
    const { slots, assign } = await scenario([[6, 2]]);
    const j = await absent(
      (await assign(slots[0].id, users.v2)).id,
      'justified',
    );
    expect(j.outcome).toBe('absent');
    expect(await balanceOf(users.v2)).toBe(100);

    const a = await assign(slots[0].id, users.v1);
    const pending = await absent(a.id, 'pending');
    expect(await balanceOf(users.v1)).toBe(100);
    const unjust = await absent(a.id, 'unjustified', pending.id);
    expect(await balanceOf(users.v1)).toBe(85);
    // Corrigée en présence : pénalité compensée, participation attribuée
    const fixed = await present(a.id, unjust.id);
    expect(await balanceOf(users.v1)).toBe(110);
    // Retour à l'absence injustifiée : une seule sanction en vigueur
    await absent(a.id, 'unjustified', fixed.id);
    expect(await balanceOf(users.v1)).toBe(85);
    const rows = await entriesOf({ user_id: users.v1.userId });
    expect(rows.map((r) => [r.origin, r.operation, r.amount, r.seq])).toEqual([
      ['missed_commitment', 'grant', -15, 1],
      ['missed_commitment', 'revoke', 15, 2],
      ['participation', 'grant', 10, 1],
      ['missed_commitment', 'grant', -15, 3],
      ['participation', 'revoke', -10, 2],
    ]);
    expect(rows[1].reverses_id).toBe(rows[0].id);
    // Rejeu du registre : mêmes effets et même solde
    const replay = replayLedger(rows);
    expect(replay.balance).toBe(85);
    expect(replay.entries.map((e) => e.balanceAfter)).toEqual(
      rows.map((r) => r.balance_after),
    );
  });

  it('désistements tardifs : justifié 0, injustifié retenu −5, sans pénalité 0', async () => {
    const { slots, assign } = await scenario([[6, 2]]);
    const late = async (user: AuthUser) => {
      const a = await assign(slots[0].id, user);
      await prisma.task_assign.update({
        where: { id: a.id },
        data: { status: 'cancelled', active_slot_id: null },
      });
      const w = await prisma.assignment_withdrawal.create({
        data: {
          assignment_id: a.id,
          user_id: user.userId,
          slot_id: slots[0].id,
          hours_before: 10,
          late: true,
          status: withdrawal_status.pending_review,
        },
      });
      await prisma.karma_event.create({
        data: {
          user_id: user.userId,
          kind: 'late_withdrawal',
          slot_id: slots[0].id,
          assignment_id: a.id,
          withdrawal_id: w.id,
        },
      });
      return w.id;
    };
    await withdrawals.reviewWithdrawal(
      await late(users.v1),
      { justified: true },
      users.owner,
    );
    expect(await balanceOf(users.v1)).toBe(100);
    await withdrawals.reviewWithdrawal(
      await late(users.v2),
      { justified: false, penaltyApplicable: true },
      users.manager,
    );
    expect(await balanceOf(users.v2)).toBe(95);
    expect((await karma.myHistory(users.v2, {})).items[0]).toMatchObject({
      origin: 'missed_commitment',
      reason: 'late_withdrawal',
      amount: -5,
    });
    await withdrawals.reviewWithdrawal(
      await late(users.heir),
      { justified: false, penaltyApplicable: false },
      users.owner,
    );
    expect(await balanceOf(users.heir)).toBe(100);
  });

  it('plafond et plancher : effets bornés, compensations exactes, aucun mouvement masqué', async () => {
    await seedBalance(users.v1, 95);
    const { slots, assign } = await scenario([[6, 2]]);
    const a = await assign(slots[0].id, users.v1);
    const r = await present(a.id);
    expect(await balanceOf(users.v1)).toBe(200);
    const grant = (await entriesOf({ user_id: users.v1.userId }))[1];
    expect([grant.amount, grant.applied]).toEqual([10, 5]);
    // Correction en absence injustifiée : comme si la participation n'avait pas existé, puis −15
    await absent(a.id, 'unjustified', r.id);
    expect(await balanceOf(users.v1)).toBe(180);

    await seedBalance(users.v2, -90);
    const b = await assign(slots[0].id, users.v2);
    const n = await absent(b.id, 'unjustified');
    expect(await balanceOf(users.v2)).toBe(0);
    // Le plancher ne bloque pas les gains futurs ; la compensation rend l'effet réel (10)
    await present(b.id, n.id);
    expect(await balanceOf(users.v2)).toBe(20);
  });

  it('plafond : participations plafonnées, sanction effective, correction d’un gain plafonné ensuite', async () => {
    await seedBalance(users.v1, 95);
    const e1 = await scenario([[6, 2]]);
    const e2 = await scenario([[6, 2]]);
    const e3 = await scenario([[6, 2]]);
    const a1 = await e1.assign(e1.slots[0].id, users.v1);
    const r1 = await present(a1.id);
    await present((await e2.assign(e2.slots[0].id, users.v1)).id);
    expect(await balanceOf(users.v1)).toBe(200);
    // Sanction après des participations au plafond : effet réel complet
    await absent((await e3.assign(e3.slots[0].id, users.v1)).id, 'unjustified');
    expect(await balanceOf(users.v1)).toBe(185);
    // Correction du 1er gain (effet 5) : la 2e participation prend sa place, sanction intacte
    await absent(a1.id, 'justified', r1.id);
    expect(await balanceOf(users.v1)).toBe(185);
    const rows = await entriesOf({ user_id: users.v1.userId });
    const replay = replayLedger(rows);
    expect(replay.balance).toBe(185);
    expect(replay.entries.map((e) => e.balanceAfter)).toEqual(
      rows.map((r) => r.balance_after),
    );
    expect(rows.reduce((t, r) => t + r.applied, 0)).toBe(85);
  });

  it('idempotence et concurrence : aucun doublon, une seule récompense', async () => {
    const { eventId, slots, assign } = await scenario([
      [8, 6],
      [6, 4],
      [4, 2],
    ]);
    const list = [
      await assign(slots[0].id, users.v1),
      await assign(slots[1].id, users.v1),
      await assign(slots[2].id, users.v1),
    ];
    await Promise.all(list.map((a) => present(a.id)));
    expect(await balanceOf(users.v1)).toBe(110);
    const again = await Promise.all(
      [1, 2, 3].map(() =>
        readCommitted(prisma, (tx) =>
          karma.reconcileVolunteer(tx, users.v1.userId, eventId),
        ),
      ),
    );
    expect(again.map((s) => s.written)).toEqual([0, 0, 0]);
    expect(await entriesOf({ user_id: users.v1.userId })).toHaveLength(1);
    // Initialisation globale rejouée : aucune écriture
    const dry = await karma.reconcileAll(true);
    expect(dry.volunteerEntries.length + dry.organizationEntries.length).toBe(
      0,
    );
  });

  it('association : +10 à la clôture avec participation validée ; une fois ; correction réévaluée', async () => {
    const { eventId, slots, assign } = await scenario([[6, 2]]);
    const a = await assign(slots[0].id, users.v1);
    const r = await present(a.id);
    const org = () => karma.organizationKarma(orgId, users.outsider);
    // Publication / déroulement : rien
    expect((await org()).balance).toBe(100);
    await closeEvent(eventId);
    await karma.reconcileOrganizationEvent(eventId);
    await Promise.all([
      karma.reconcileOrganizationEvent(eventId),
      karma.reconcileOrganizationEvent(eventId),
    ]);
    expect((await org()).balance).toBe(110);
    expect(
      await entriesOf({ organization_id: orgId }).then((x) => x.length),
    ).toBe(1);
    // Correction après clôture : plus aucune participation validée → compensée
    await absent(a.id, 'justified', r.id);
    expect((await org()).balance).toBe(100);
    expect(await balanceOf(users.v1)).toBe(100);
    const h = await karma.organizationHistory(orgId, users.manager, {});
    expect(h.items.map((i) => [i.origin, i.operation, i.amount])).toEqual([
      ['event_completed', 'revoke', -10],
      ['event_completed', 'grant', 10],
    ]);
    // Aucun bénévole ni motif dans l'historique associatif
    expect(JSON.stringify(h)).not.toMatch(/v1|Correction|user/);
  });

  it('association : membre participant validé par un autre membre récompensé ; auto-validation jamais', async () => {
    const team = await scenario([[6, 2]]);
    // Le gestionnaire participe ; le propriétaire valide sa présence
    await present((await team.assign(team.slots[0].id, users.manager)).id);
    await closeEvent(team.eventId);
    expect((await karma.organizationKarma(orgId, users.owner)).balance).toBe(
      110,
    );
    expect(await balanceOf(users.manager)).toBe(110);

    // Fait de participation « validé » par le bénévole lui-même (hors API) : sans effet
    const self = await scenario([[6, 2]]);
    const a = await self.assign(self.slots[0].id, users.owner);
    await prisma.karma_event.create({
      data: {
        user_id: users.owner.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: a.slot_id!,
        assignment_id: a.id,
        decided_by_id: users.owner.userId,
      },
    });
    await closeEvent(self.eventId);
    await readCommitted(prisma, (tx) =>
      karma.reconcileVolunteer(tx, users.owner.userId, self.eventId),
    );
    expect((await karma.organizationKarma(orgId, users.owner)).balance).toBe(
      110,
    );
    expect(await balanceOf(users.owner)).toBe(100);
  });

  it('association : annulé ou sans participation validée : 0', async () => {
    const cancelled = await scenario([[6, 2]]);
    await present((await cancelled.assign(cancelled.slots[0].id, users.v1)).id);
    await prisma.event.update({
      where: { id: cancelled.eventId },
      data: { status: event_status.cancelled },
    });
    await karma.reconcileOrganizationEvent(cancelled.eventId);

    const empty = await scenario([[6, 2]]);
    await absent(
      (await empty.assign(empty.slots[0].id, users.v2)).id,
      'unjustified',
    );
    await closeEvent(empty.eventId);

    expect((await karma.organizationKarma(orgId, users.owner)).balance).toBe(
      100,
    );
    expect(await entriesOf({ organization_id: orgId })).toHaveLength(0);
  });

  it('file persistante : arrêt après validation, redémarrage, événement ancien, compensation', async () => {
    const orgBalance = async () =>
      (await karma.organizationKarma(orgId, users.owner)).balance;
    // Clôture validée, serveur arrêté avant le traitement : la demande reste due
    const { eventId, slots, assign } = await scenario([[6, 2]]);
    const a = await assign(slots[0].id, users.v1);
    const r = await present(a.id);
    await closeEvent(eventId, false, ago(24 * 400));
    expect(await orgBalance()).toBe(100);
    expect((await syncOf(eventId))?.next_attempt_at).not.toBeNull();
    // « Redémarrage » : nouvelle instance, passage périodique
    const restarted = new KarmaService(
      prisma,
      new ResourceAccessService(prisma),
    );
    expect(
      await restarted.processPendingOrganizationSyncs(new Date(), 1000),
    ).toBeGreaterThanOrEqual(1);
    expect(await orgBalance()).toBe(110);
    expect((await syncOf(eventId))?.next_attempt_at).toBeNull();
    await restarted.processPendingOrganizationSyncs(new Date(), 1000);
    expect(await entriesOf({ organization_id: orgId })).toHaveLength(1);

    // Correction d'une présence sur un événement clôturé il y a plus d'un an, traitement
    // immédiat perdu : compensation rattrapée par la file (aucune limite d'ancienneté)
    const skip = jest
      .spyOn(karma, 'processOrganizationSyncSafely')
      .mockResolvedValueOnce();
    await absent(a.id, 'justified', r.id);
    expect(skip).toHaveBeenCalledTimes(1);
    expect(await orgBalance()).toBe(110);
    await restarted.processPendingOrganizationSyncs(new Date(), 1000);
    expect(await orgBalance()).toBe(100);
    expect(
      (await entriesOf({ organization_id: orgId })).map((e) => e.operation),
    ).toEqual(['grant', 'revoke']);
  });

  it('file persistante : exécutions concurrentes, nouvelle demande pendant le traitement, échec différé', async () => {
    const { eventId, slots, assign } = await scenario([[6, 2]]);
    await present((await assign(slots[0].id, users.v1)).id);
    await closeEvent(eventId, false);
    const now = new Date();
    await Promise.all([
      karma.processOrganizationSync(eventId),
      karma.processOrganizationSync(eventId),
      karma.processPendingOrganizationSyncs(now, 1000),
    ]);
    expect(await entriesOf({ organization_id: orgId })).toHaveLength(1);
    expect((await syncOf(eventId))?.next_attempt_at).toBeNull();

    // Nouvelle demande validée pendant un traitement : la demande reste due
    const original = (
      karma as unknown as {
        reconcileOrganizationEventTx: (...args: unknown[]) => Promise<unknown>;
      }
    ).reconcileOrganizationEventTx.bind(karma);
    const spy = jest
      .spyOn(karma as never, 'reconcileOrganizationEventTx')
      .mockImplementationOnce((async (...args: unknown[]) => {
        await readCommitted(prisma, (tx) =>
          karma.requestOrganizationSync(tx, eventId),
        );
        return original(...args);
      }) as never);
    await readCommitted(prisma, (tx) =>
      karma.requestOrganizationSync(tx, eventId),
    );
    await karma.processOrganizationSync(eventId);
    expect((await syncOf(eventId))?.next_attempt_at).not.toBeNull();
    await karma.processOrganizationSync(eventId);
    const settled = await syncOf(eventId);
    expect(settled?.next_attempt_at).toBeNull();
    expect(settled?.processed_version).toBe(settled?.requested_version);

    // Échec : nouvel essai différé, puis traitement à l'échéance
    spy.mockRejectedValueOnce(new Error('panne') as never);
    await readCommitted(prisma, (tx) =>
      karma.requestOrganizationSync(tx, eventId),
    );
    const t0 = new Date();
    expect(await karma.processOrganizationSync(eventId, t0)).toBe(false);
    const failed = await syncOf(eventId);
    expect(failed?.attempts).toBe(1);
    expect(failed!.next_attempt_at!.getTime()).toBeGreaterThan(t0.getTime());
    await karma.processPendingOrganizationSyncs(t0, 1000);
    expect((await syncOf(eventId))?.attempts).toBe(1);
    await karma.processPendingOrganizationSyncs(
      new Date(t0.getTime() + 2 * 60_000),
      1000,
    );
    expect(await syncOf(eventId)).toMatchObject({
      next_attempt_at: null,
      attempts: 0,
    });
    spy.mockRestore();
    expect(await entriesOf({ organization_id: orgId })).toHaveLength(1);
  });

  it('équipe : score de karma (nombre seul) dans les candidatures reçues et le suivi des missions', async () => {
    await seedBalance(users.v2, -20);
    const { eventId, taskId, slots, assign } = await scenario([[6, 2]]);
    await prisma.user_apply_task.create({
      data: {
        task_id: taskId,
        user_id: users.v2.userId,
        slot_id: slots[0].id,
        state: 'in_progress',
        slot_task: [],
      },
    });
    await assign(slots[0].id, users.v1);
    const apps = await appQueries.eventApplications(eventId, users.manager);
    expect(apps.applications.map((x) => x.volunteer.karma)).toEqual([80]);
    const att = await attendance.eventAttendance(eventId, users.owner);
    const volunteer = att.slots[0].assignments[0].volunteer;
    expect(volunteer).toEqual({
      id: users.v1.userId,
      name: expect.any(String) as string,
      karma: 100,
    });
    // Ni historique, ni sanction, ni motif : un nombre
    expect(JSON.stringify(apps.applications[0].volunteer)).not.toMatch(
      /missed|participation|history|reason/,
    );
    for (const u of [users.outsider, users.v1])
      await expect(appQueries.eventApplications(eventId, u)).rejects.toThrow(
        ForbiddenException,
      );
  });

  it('transfert de propriété : karma associatif inchangé, historique suivant les droits', async () => {
    const { eventId, slots, assign } = await scenario([[6, 2]]);
    await present((await assign(slots[0].id, users.v1)).id);
    await closeEvent(eventId);
    const before = await karma.organizationKarma(orgId, users.owner);
    await prisma.organization.update({
      where: { id: orgId },
      data: { user_id: users.heir.userId },
    });
    try {
      expect(await karma.organizationKarma(orgId, users.heir)).toEqual(before);
      expect(
        (await karma.organizationHistory(orgId, users.heir, {})).items,
      ).toHaveLength(1);
      await expect(
        karma.organizationHistory(orgId, users.owner, {}),
      ).rejects.toThrow(ForbiddenException);
      // Le karma personnel des propriétaires n'est pas concerné
      expect(await balanceOf(users.owner)).toBe(100);
      expect(await balanceOf(users.heir)).toBe(100);
    } finally {
      await prisma.organization.update({
        where: { id: orgId },
        data: { user_id: users.owner.userId },
      });
    }
  });

  it('permissions : historique associatif réservé à l’équipe et aux admins ; association masquée', async () => {
    for (const u of [users.outsider, users.v1])
      await expect(karma.organizationHistory(orgId, u, {})).rejects.toThrow(
        ForbiddenException,
      );
    for (const u of [users.owner, users.manager, users.admin])
      await expect(
        karma.organizationHistory(orgId, u, {}),
      ).resolves.toHaveProperty('items');
    await prisma.organization.update({
      where: { id: orgId },
      data: { status: organization_status.suspended },
    });
    try {
      await expect(
        karma.organizationKarma(orgId, users.outsider),
      ).rejects.toThrow(NotFoundException);
      await expect(
        karma.organizationKarma(orgId, users.manager),
      ).resolves.toHaveProperty('balance');
    } finally {
      await prisma.organization.update({
        where: { id: orgId },
        data: { status: organization_status.active },
      });
    }
    await expect(karma.organizationKarma(-1, users.admin)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('pagination de l’historique personnel, compte anonymisé ignoré, réalisations', async () => {
    for (let i = 0; i < 3; i++) {
      const s = await scenario([[6, 2]]);
      await present((await s.assign(s.slots[0].id, users.v1)).id);
    }
    const p1 = await karma.myHistory(users.v1, { limit: 2 });
    expect(p1.items).toHaveLength(2);
    const p2 = await karma.myHistory(users.v1, { cursor: p1.nextCursor! });
    expect(p2.items).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
    // Personne d'autre ne voit ce karma : l'API ne lit que le compte de l'appelant
    expect((await karma.mine(users.v2)).balance).toBe(100);

    // Compte anonymisé : aucun nouveau mouvement
    const s = await scenario([[6, 2]]);
    const a = await s.assign(s.slots[0].id, users.v2);
    await prisma.user.update({
      where: { id: users.v2.userId },
      data: { deleted_at: new Date() },
    });
    try {
      await present(a.id);
      expect(await entriesOf({ user_id: users.v2.userId })).toHaveLength(0);
    } finally {
      await prisma.user.update({
        where: { id: users.v2.userId },
        data: { deleted_at: null },
      });
    }
  });
});
