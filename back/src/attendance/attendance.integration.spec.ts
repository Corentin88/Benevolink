/**
 * Lot 4c — suivi des participations : droits, règles horaires, absences et justifications,
 * départs anticipés, corrections tracées, concurrence, karma sans doublon, conservation.
 * Base benevolink_test, vrais services et Prisma. Créneaux posés directement en base (passés).
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { Test } from '@nestjs/testing';
import {
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  task_status,
  task_slot_status,
  task_type,
  user_role,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AttendanceService } from './attendance.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

jest.setTimeout(30_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.4c.${SUFFIX}@test.fr`;
const H = 3_600_000;
const PDF = Buffer.from('%PDF-1.4 justificatif 4c');
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);

describe('Suivi des participations (intégration)', () => {
  let prisma: PrismaService;
  let attendance: AttendanceService;
  let orgId: number;
  let addressId: number;
  const users: Record<
    'owner' | 'manager' | 'admin' | 'outsider' | 'v1' | 'v2',
    AuthUser
  > = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.4c.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const evts = await prisma.event.findMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
      select: { id: true },
    });
    const taskWhere = { task: { event_id: { in: evts.map((e) => e.id) } } };
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.attendance_claim.deleteMany({
      where: { user_id: { in: ids } },
    });
    // Registre chaîné (correction_of) : rompre les liens avant suppression
    await prisma.attendance_record.updateMany({
      where: { assignment: taskWhere },
      data: { correction_of_id: null },
    });
    await prisma.attendance_record.deleteMany({
      where: { assignment: taskWhere },
    });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({
      where: { task: { event_id: { in: evts.map((e) => e.id) } } },
    });
    await prisma.task.deleteMany({
      where: { event_id: { in: evts.map((e) => e.id) } },
    });
    await prisma.event.deleteMany({
      where: { id: { in: evts.map((e) => e.id) } },
    });
    await prisma.organization_manager.deleteMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.address.deleteMany({
      where: { id: { in: orgs.map((o) => o.address_id) } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  /**
   * Événement en cours : créneau « fini » (−6 h → −2 h), « en cours » (−1 h → +2 h),
   * « à venir » (+5 h → +8 h). v1 et v2 affectés au créneau fini.
   */
  const setup = async () => {
    const event = await prisma.event.create({
      data: {
        name: 'Festival 4c',
        description: 'Test 4c',
        address_id: addressId,
        organization_id: orgId,
        status: event_status.in_progress,
        start: ago(10),
        end: ago(-10),
      },
    });
    const task = await prisma.task.create({
      data: {
        name: 'Bar',
        description: 'Tenue du bar',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 6,
        start: ago(6),
        end: ago(-8),
        event_id: event.id,
        slot_task: [],
      },
    });
    const slot = (start: number, end: number) =>
      prisma.task_slot.create({
        data: {
          task_id: task.id,
          start: ago(start),
          end: ago(end),
          capacity: 2,
        },
      });
    const [done, running, upcoming] = [
      await slot(6, 2),
      await slot(1, -2),
      await slot(-5, -8),
    ];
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
    return {
      eventId: event.id,
      taskId: task.id,
      done,
      running,
      upcoming,
      a1: await assign(done.id, users.v1),
      a2: await assign(done.id, users.v2),
      assign,
    };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttendanceService,
        RewardSyncService,
        ResourceAccessService,
        KarmaService,
        BadgeService,
        ReviewService,
        PrismaService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    attendance = moduleRef.get(AttendanceService);
    await purge();
    for (const name of [
      'owner',
      'manager',
      'admin',
      'outsider',
      'v1',
      'v2',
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
        data: { city: 'Nancy', postal_code: '54000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 4c ${SUFFIX}`,
          description: 'Association de test 4c',
          user_id: users.owner.userId,
          address_id: addressId,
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

  it('droits : équipe et admin ; ni bénévole ni tiers ; jamais sa propre participation', async () => {
    const { eventId, a1, done, assign } = await setup();
    for (const u of [users.outsider, users.v1]) {
      await expect(attendance.eventAttendance(eventId, u)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        attendance.record(
          a1.id,
          { outcome: 'present', expectedRecordId: null },
          u,
        ),
      ).rejects.toThrow(ForbiddenException);
    }
    for (const u of [users.owner, users.manager, users.admin]) {
      const view = await attendance.eventAttendance(eventId, u);
      expect(
        view.slots.find((s) => s.id === done.id)!.assignments.map((a) => a.id),
      ).toContain(a1.id);
    }
    // Un gestionnaire affecté ne pointe pas sa propre mission
    const own = await assign(done.id, users.manager);
    expect(
      codeOf(
        await attendance
          .record(
            own.id,
            { outcome: 'present', expectedRecordId: null },
            users.manager,
          )
          .catch((e) => e),
      ),
    ).toBe('SELF_ATTENDANCE');
  });

  it('règles horaires et missions non pointées jamais considérées effectuées', async () => {
    const { eventId, running, upcoming, assign, a1 } = await setup();
    const r = await assign(running.id, users.v1);
    const u = await assign(upcoming.id, users.v2);
    expect(
      codeOf(
        await attendance
          .record(
            r.id,
            { outcome: 'present', expectedRecordId: null },
            users.owner,
          )
          .catch((e) => e),
      ),
    ).toBe('MISSION_NOT_FINISHED');
    expect(
      codeOf(
        await attendance
          .record(
            u.id,
            { outcome: 'absent', expectedRecordId: null },
            users.owner,
          )
          .catch((e) => e),
      ),
    ).toBe('MISSION_NOT_STARTED');
    // Absence possible dès le début ; départ anticipé déjà écoulé
    await attendance.record(
      r.id,
      { outcome: 'partial', minutesWorked: 30, expectedRecordId: null },
      users.owner,
    );
    const view = await attendance.eventAttendance(eventId, users.owner);
    const fin = view.slots.find((s) => s.phase === 'finished')!;
    expect(fin.assignments.find((a) => a.id === a1.id)!.current).toBeNull();
    expect(
      (await prisma.task_assign.findUniqueOrThrow({ where: { id: a1.id } }))
        .status,
    ).toBe(assignment_status.active);
    expect(view.totals).toMatchObject({ partial: 1, toRecord: 2 });
  });

  it('présence confirmée : statut, participation tracée, bonus de remplacement confirmé, sans doublon', async () => {
    const { a1, done } = await setup();
    await prisma.karma_event.create({
      data: {
        user_id: users.v1.userId,
        kind: 'late_replacement',
        slot_id: done.id,
        assignment_id: a1.id,
      },
    });
    const rec = await attendance.record(
      a1.id,
      { outcome: 'present', note: 'RAS', expectedRecordId: null },
      users.manager,
    );
    expect(rec).toMatchObject({ outcome: 'present', note: 'RAS' });
    expect(rec.recordedBy).toContain('manager');
    expect(
      (await prisma.task_assign.findUniqueOrThrow({ where: { id: a1.id } }))
        .status,
    ).toBe(assignment_status.completed);
    const karma = await prisma.karma_event.findMany({
      where: { assignment_id: a1.id },
      orderBy: { kind: 'asc' },
    });
    expect(karma.map((k) => [k.kind, k.status])).toEqual([
      ['late_replacement', 'confirmed'],
      ['participation', 'confirmed'],
    ]);
    // Pointage identique rejoué sans connaître le pointage en vigueur : refusé
    expect(
      codeOf(
        await attendance
          .record(
            a1.id,
            { outcome: 'present', expectedRecordId: null },
            users.owner,
          )
          .catch((e) => e),
      ),
    ).toBe('STALE_ATTENDANCE');
    // Index unique : pas de second événement de participation
    await expect(
      prisma.karma_event.create({
        data: {
          user_id: users.v1.userId,
          kind: 'participation',
          slot_id: done.id,
          assignment_id: a1.id,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('absence à examiner puis injustifiée ; correction tracée vers présence sans doublon de karma', async () => {
    const { a2 } = await setup();
    const absent = await attendance.record(
      a2.id,
      { outcome: 'absent', expectedRecordId: null },
      users.owner,
    );
    expect(absent.absenceStatus).toBe('pending');
    // Statuer sur l'absence n'exige pas de motif de correction
    const unjust = await attendance.record(
      a2.id,
      {
        outcome: 'absent',
        absenceStatus: 'unjustified',
        note: 'Aucune nouvelle',
        expectedRecordId: absent.id,
      },
      users.owner,
    );
    let k = await prisma.karma_event.findFirstOrThrow({
      where: { assignment_id: a2.id, kind: 'no_show' },
    });
    expect(k.status).toBe('confirmed');
    expect(
      (await prisma.task_assign.findUniqueOrThrow({ where: { id: a2.id } }))
        .status,
    ).toBe(assignment_status.no_show);

    // Correction : motif obligatoire
    await expect(
      attendance.record(
        a2.id,
        { outcome: 'present', expectedRecordId: unjust.id },
        users.manager,
      ),
    ).rejects.toThrow('motif');
    const fixed = await attendance.record(
      a2.id,
      {
        outcome: 'present',
        expectedRecordId: unjust.id,
        correctionReason: 'Erreur de pointage : présent au bar',
      },
      users.manager,
    );
    expect(fixed).toMatchObject({
      correctionOfId: unjust.id,
      correctionReason: 'Erreur de pointage : présent au bar',
    });
    k = await prisma.karma_event.findFirstOrThrow({
      where: { assignment_id: a2.id, kind: 'no_show' },
    });
    expect(k.status).toBe('dismissed');
    expect(
      await prisma.karma_event.count({ where: { assignment_id: a2.id } }),
    ).toBe(2); // no_show (écarté) + participation
    const history = await prisma.attendance_record.findMany({
      where: { assignment_id: a2.id },
      orderBy: { id: 'asc' },
    });
    expect(history).toHaveLength(3);
    expect(history.filter((h) => h.superseded_at === null)).toHaveLength(1);
    expect(history[0].superseded_at).not.toBeNull();
  });

  it('départ anticipé : durée bornée ; bonus de remplacement confirmé, absence → bonus écarté', async () => {
    const { a1, a2, done } = await setup();
    await expect(
      attendance
        .record(
          a1.id,
          { outcome: 'partial', minutesWorked: 240, expectedRecordId: null },
          users.owner,
        )
        .catch((e) => codeOf(e)),
    ).resolves.toBe('INVALID_DURATION');
    const p = await attendance.record(
      a1.id,
      {
        outcome: 'partial',
        minutesWorked: 90,
        note: 'Parti à 11 h 30',
        expectedRecordId: null,
      },
      users.owner,
    );
    expect(p).toMatchObject({ outcome: 'partial', minutesWorked: 90 });
    await prisma.karma_event.create({
      data: {
        user_id: users.v2.userId,
        kind: 'late_replacement',
        slot_id: done.id,
        assignment_id: a2.id,
      },
    });
    await attendance.record(
      a2.id,
      { outcome: 'absent', absenceStatus: 'justified', expectedRecordId: null },
      users.owner,
    );
    const ks = await prisma.karma_event.findMany({
      where: { assignment_id: a2.id },
      orderBy: { kind: 'asc' },
    });
    expect(ks.map((x) => [x.kind, x.status])).toEqual([
      ['no_show', 'dismissed'],
      ['late_replacement', 'dismissed'],
    ]);
  });

  it('bonus de remplacement : départ anticipé = décision explicite ; corrections sans doublon', async () => {
    const { a1, done } = await setup();
    await prisma.karma_event.create({
      data: {
        user_id: users.v1.userId,
        kind: 'late_replacement',
        slot_id: done.id,
        assignment_id: a1.id,
      },
    });
    const bonus = () =>
      prisma.karma_event.findMany({
        where: { assignment_id: a1.id, kind: 'late_replacement' },
      });
    await expect(
      attendance
        .record(
          a1.id,
          { outcome: 'partial', minutesWorked: 60, expectedRecordId: null },
          users.owner,
        )
        .catch((e) => codeOf(e)),
    ).resolves.toBe('BONUS_DECISION_REQUIRED');
    const r1 = await attendance.record(
      a1.id,
      {
        outcome: 'partial',
        minutesWorked: 60,
        replacementBonus: true,
        expectedRecordId: null,
      },
      users.owner,
    );
    expect((await bonus()).map((k) => k.status)).toEqual(['confirmed']);
    // Correction : départ non justifié → bonus écarté, même ligne
    const r2 = await attendance.record(
      a1.id,
      {
        outcome: 'partial',
        minutesWorked: 60,
        replacementBonus: false,
        expectedRecordId: r1.id,
        correctionReason: 'Départ non justifié',
      },
      users.owner,
    );
    let ks = await bonus();
    expect(ks).toHaveLength(1);
    expect(ks[0]).toMatchObject({ status: 'dismissed', attendance_id: r2.id });
    // Correction : participation complète → bonus retenu
    const r3 = await attendance.record(
      a1.id,
      {
        outcome: 'present',
        expectedRecordId: r2.id,
        correctionReason: 'Erreur de saisie',
      },
      users.owner,
    );
    ks = await bonus();
    expect(ks).toHaveLength(1);
    expect(ks[0]).toMatchObject({ status: 'confirmed', attendance_id: r3.id });
    const all = await prisma.karma_event.findMany({
      where: { assignment_id: a1.id },
    });
    expect(all.map((k) => k.kind).sort()).toEqual([
      'late_replacement',
      'participation',
    ]);
  });

  it('affectation ou créneau annulé : aucun pointage', async () => {
    const { a1, a2, done } = await setup();
    await prisma.task_assign.update({
      where: { id: a1.id },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    expect(
      codeOf(
        await attendance
          .record(
            a1.id,
            { outcome: 'absent', expectedRecordId: null },
            users.owner,
          )
          .catch((e) => e),
      ),
    ).toBe('ASSIGNMENT_CANCELLED');
    await prisma.task_slot.update({
      where: { id: done.id },
      data: { status: task_slot_status.cancelled },
    });
    expect(
      codeOf(
        await attendance
          .record(
            a2.id,
            { outcome: 'present', expectedRecordId: null },
            users.owner,
          )
          .catch((e) => e),
      ),
    ).toBe('SLOT_CANCELLED');
  });

  it('concurrence : deux pointages simultanés → un seul en vigueur, un événement de karma', async () => {
    const { a1 } = await setup();
    const results = await Promise.allSettled([
      attendance.record(
        a1.id,
        { outcome: 'present', expectedRecordId: null },
        users.owner,
      ),
      attendance.record(
        a1.id,
        {
          outcome: 'absent',
          absenceStatus: 'unjustified',
          expectedRecordId: null,
        },
        users.manager,
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected')!;
    expect(codeOf(rejected.reason)).toBe('STALE_ATTENDANCE');
    expect(
      await prisma.attendance_record.count({
        where: { assignment_id: a1.id },
      }),
    ).toBe(1);
    expect(
      await prisma.karma_event.count({ where: { assignment_id: a1.id } }),
    ).toBe(1);
  });

  it('demandes du bénévole : justification avec justificatif privé, correction, traitement par l’équipe', async () => {
    const { eventId, a1, a2 } = await setup();
    // Rien à contester tant que rien n'est pointé ; jamais sur la mission d'un autre
    expect(
      codeOf(
        await attendance
          .createClaim(
            a1.id,
            { kind: 'correction', message: 'Erreur' },
            users.v1,
          )
          .catch((e) => e),
      ),
    ).toBe('NOT_RECORDED');
    await expect(
      attendance.createClaim(
        a1.id,
        { kind: 'correction', message: 'x' },
        users.v2,
      ),
    ).rejects.toThrow(NotFoundException);

    await attendance.record(
      a1.id,
      { outcome: 'absent', expectedRecordId: null },
      users.owner,
    );
    const claim = await attendance.createClaim(
      a1.id,
      { kind: 'justification', message: 'Malade, certificat joint' },
      users.v1,
    );
    expect(
      codeOf(
        await attendance
          .createClaim(
            a1.id,
            { kind: 'correction', message: 'Autre' },
            users.v1,
          )
          .catch((e) => e),
      ),
    ).toBe('CLAIM_ALREADY_OPEN');
    await expect(
      attendance.addClaimAttachment(
        claim.id,
        { originalname: 'x.pdf', size: 6, buffer: Buffer.from('<html>') },
        users.v1,
      ),
    ).rejects.toThrow();
    await attendance.addClaimAttachment(
      claim.id,
      { originalname: 'certificat.pdf', size: PDF.length, buffer: PDF },
      users.v1,
    );
    // Lot 7g : quarantaine jusqu'au verdict antivirus, puis analyse saine
    await expect(
      attendance.getClaimAttachment(claim.id, users.manager),
    ).rejects.toThrow('Analyse antivirus');
    await prisma.withdrawal_attachment.updateMany({
      where: { claim_id: claim.id },
      data: { scan_status: 'clean' },
    });
    expect(
      (
        await attendance.getClaimAttachment(claim.id, users.manager)
      ).data.equals(PDF),
    ).toBe(true);
    for (const u of [users.v2, users.outsider])
      await expect(attendance.getClaimAttachment(claim.id, u)).rejects.toThrow(
        ForbiddenException,
      );
    // Vue équipe : demande ouverte visible, contenu jamais exposé
    const view = await attendance.eventAttendance(eventId, users.owner);
    const row = view.slots
      .flatMap((s) => s.assignments)
      .find((a) => a.id === a1.id)!;
    expect(row.openClaim?.id).toBe(claim.id);
    expect(JSON.stringify(view)).not.toContain('"data"');

    // Le bénévole ne traite pas sa demande ; l'équipe accepte puis statue sur l'absence
    await expect(
      attendance.resolveClaim(claim.id, { accepted: true }, users.v1),
    ).rejects.toThrow(ForbiddenException);
    const resolved = await attendance.resolveClaim(
      claim.id,
      { accepted: true, note: 'Certificat reçu' },
      users.manager,
    );
    expect(resolved).toMatchObject({
      status: 'accepted',
      resolutionNote: 'Certificat reçu',
    });
    expect(
      codeOf(
        await attendance
          .resolveClaim(claim.id, { accepted: false }, users.owner)
          .catch((e) => e),
      ),
    ).toBe('CLAIM_NOT_OPEN');
    const att = await prisma.withdrawal_attachment.findUniqueOrThrow({
      where: { claim_id: claim.id },
    });
    expect(att.purge_after.getTime()).toBeLessThanOrEqual(
      Date.now() + 31 * 24 * H,
    );

    // Demande de correction sur une présence
    await attendance.record(
      a2.id,
      { outcome: 'present', expectedRecordId: null },
      users.owner,
    );
    expect(
      codeOf(
        await attendance
          .createClaim(a2.id, { kind: 'justification', message: 'x' }, users.v2)
          .catch((e) => e),
      ),
    ).toBe('NOT_ABSENT');
    await attendance.createClaim(
      a2.id,
      { kind: 'correction', message: 'Je suis resté jusqu’à la fin' },
      users.v2,
    );
    const mine = await attendance.mine(users.v2);
    const mineRow = mine.find((m) => m.assignmentId === a2.id)!;
    expect(mineRow.current.outcome).toBe('present');
    expect(mineRow.claims[0].status).toBe('open');
  });

  it('non-régression : aucune affectation créée ni supprimée par le suivi', async () => {
    const { a1, a2 } = await setup();
    const before = await prisma.task_assign.count();
    await attendance.record(
      a1.id,
      { outcome: 'present', expectedRecordId: null },
      users.owner,
    );
    await attendance.record(
      a2.id,
      { outcome: 'absent', expectedRecordId: null },
      users.owner,
    );
    expect(await prisma.task_assign.count()).toBe(before);
  });
});
