/**
 * Lot 5a — notifications internes : création par les opérations métier, destinataires,
 * idempotence (rejeu et concurrence), absence de notification sur échec, lecture et isolation.
 * Base benevolink_test, vrais services et Prisma (e-mails simulés).
 */
import { Test } from '@nestjs/testing';
import { HttpException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  notification_kind,
  reconfirmation_status,
  task_type,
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
import { ScheduleService } from 'src/schedule/schedule.service';
import { ReconfirmationService } from 'src/schedule/reconfirmation.service';
import { ScheduleNotificationService } from 'src/schedule/schedule-notification.service';
import { ApplicationService } from 'src/application/application.service';
import { AttendanceService } from 'src/attendance/attendance.service';
import { NotificationService } from './notification.service';
import { notify } from './notify';

jest.setTimeout(30_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.5a.${SUFFIX}@test.fr`;
const DAY = 86_400_000;
const H = 3_600_000;
let BASE = 0;
const at = (d: number, h = 0) =>
  new Date(Math.floor((BASE + d * DAY + h * H) / 1000) * 1000);
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;

describe('Notifications internes (intégration)', () => {
  let prisma: PrismaService;
  let tasks: TaskService;
  let events: EventService;
  let schedule: ScheduleService;
  let reconfirmations: ReconfirmationService;
  let apps: ApplicationService;
  let attendance: AttendanceService;
  let notifications: NotificationService;
  let orgId: number;
  const users: Record<'owner' | 'manager' | 'v1' | 'v2' | 'v3', AuthUser> =
    {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.5a.', endsWith: '@test.fr' } },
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
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.attendance_claim.deleteMany({
      where: { user_id: { in: ids } },
    });
    await prisma.attendance_record.deleteMany({
      where: { assignment: taskWhere },
    });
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
    await prisma.event_status_history.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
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

  /** Événement publié J+10 ; « Bar » : A (J+10 10-14, 2 places), B (J+10 15-18, 1 place). */
  const setup = async () => {
    const event = await events.create(
      {
        name: 'Festival 5a',
        description: 'Événement de test 5a',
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
        slots: [
          { start: at(10, 10), end: at(10, 14), capacity: 2 },
          { start: at(10, 15), end: at(10, 18), capacity: 1 },
        ],
      },
      users.owner,
    );
    await events.publish(event.id, users.owner);
    return {
      eventId: event.id,
      barId: bar.id,
      A: bar.slots[0].id,
      B: bar.slots[1].id,
    };
  };

  const notes = (user: AuthUser, kind?: notification_kind) =>
    prisma.notification.findMany({
      where: { user_id: user.userId, ...(kind ? { kind } : {}) },
      orderBy: { id: 'asc' },
    });
  const accepted = async (slotId: number, volunteer: AuthUser) => {
    const app = await apps.apply(slotId, {}, volunteer);
    await apps.decide(app.id, { decision: 'accept' }, users.owner);
    return prisma.task_assign.findFirstOrThrow({
      where: {
        slot_id: slotId,
        user_id: volunteer.userId,
        status: assignment_status.active,
      },
    });
  };

  beforeAll(async () => {
    BASE = Math.floor(Date.now() / DAY) * DAY;
    const moduleRef = await Test.createTestingModule({
      providers: [
        TaskService,
        EventService,
        ScheduleService,
        ReconfirmationService,
        ApplicationService,
        AttendanceService,
        NotificationService,
        ResourceAccessService,
        PrismaService,
        DomainService,
        SkillCategoryService,
        {
          provide: ScheduleNotificationService,
          useValue: {
            engagementsCancelled: jest.fn().mockResolvedValue(undefined),
            reconfirmationsRequested: jest.fn().mockResolvedValue(undefined),
          },
        },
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
    tasks = moduleRef.get(TaskService);
    events = moduleRef.get(EventService);
    schedule = moduleRef.get(ScheduleService);
    reconfirmations = moduleRef.get(ReconfirmationService);
    apps = moduleRef.get(ApplicationService);
    attendance = moduleRef.get(AttendanceService);
    notifications = moduleRef.get(NotificationService);
    await purge();
    await prisma.domain.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
    for (const name of ['owner', 'manager', 'v1', 'v2', 'v3'] as const) {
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
          name: `Asso 5a ${SUFFIX}`,
          description: 'Association de test 5a',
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

  beforeEach(async () => {
    const ids = Object.values(users).map((u) => u.userId);
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.task_assign.updateMany({
      where: { user_id: { in: ids } },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    await prisma.assignment_reconfirmation.updateMany({
      where: { user_id: { in: ids }, status: reconfirmation_status.pending },
      data: { status: reconfirmation_status.cancelled },
    });
  });

  it('candidature : équipe prévenue (propriétaire et gestionnaire), jamais le candidat ; liste d’attente non notifiée ; échec = aucune notification', async () => {
    const { eventId, A, B } = await setup();
    const app = await apps.apply(A, {}, users.v1);
    for (const member of [users.owner, users.manager]) {
      const [n] = await notes(member, 'application_received');
      expect(n).toMatchObject({
        resource_type: 'application',
        resource_id: app.id,
        event_id: eventId,
        link: `/event/${eventId}/candidatures`,
        read_at: null,
      });
      // Aucune donnée personnelle du candidat dans le texte
      expect(`${n.title} ${n.body}`).not.toMatch(/v1|Test|@/);
    }
    expect(await notes(users.v1)).toHaveLength(0);

    // Liste d'attente : rien à décider
    await accepted(B, users.v2);
    await prisma.notification.deleteMany({
      where: { user_id: { in: Object.values(users).map((u) => u.userId) } },
    });
    await apps.apply(B, { waitlist: true }, users.v3);
    expect(await notes(users.owner, 'application_received')).toHaveLength(0);
    // Créneau complet sans liste d'attente : action refusée, aucune notification
    const err = await apps.apply(B, {}, users.v1).catch((e) => e);
    expect(codeOf(err)).toBe('SLOT_FULL');
    expect(await notes(users.owner)).toHaveLength(0);
  });

  it('décision : bénévole notifié une seule fois (décision rejouée), décideur exclu', async () => {
    const { A } = await setup();
    const a1 = await apps.apply(A, {}, users.v1);
    const a2 = await apps.apply(A, {}, users.v2);
    await apps.decide(a1.id, { decision: 'accept' }, users.manager);
    await apps.decide(a1.id, { decision: 'accept' }, users.manager); // rejeu idempotent
    await apps.decide(
      a2.id,
      { decision: 'deny', note: 'Motif privé' },
      users.owner,
    );
    expect(await notes(users.v1, 'application_accepted')).toHaveLength(1);
    const [denied] = await notes(users.v2, 'application_denied');
    expect(denied.link).toBe('/mes-candidatures');
    expect(denied.body).not.toContain('Motif privé');
    expect(
      (await notes(users.manager)).filter(
        (n) => n.kind !== 'application_received',
      ),
    ).toHaveLength(0);
  });

  it('place proposée, désistement tardif, report et réponse, annulations', async () => {
    const { eventId, barId, A, B } = await setup();
    // Proposition de place au premier de la liste d'attente
    const holder = await accepted(B, users.v2);
    await apps.apply(B, { waitlist: true }, users.v1);
    await prisma.task_assign.update({
      where: { id: holder.id },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    const offer = await apps.offerSeat(B, {}, users.owner);
    const [o] = await notes(users.v1, 'waitlist_offer');
    expect(o).toMatchObject({
      resource_id: offer.id,
      link: '/mes-candidatures',
    });

    // Report du créneau A : reconfirmation demandée au bénévole affecté
    const mission = await accepted(A, users.v3);
    const slot = await prisma.task_slot.findUniqueOrThrow({ where: { id: A } });
    await schedule.rescheduleSlot(
      A,
      {
        start: at(10, 11),
        end: at(10, 15),
        reason: 'Retard du traiteur',
        version: slot.version,
      },
      users.owner,
    );
    const [req] = await notes(users.v3, 'reconfirmation_requested');
    expect(req.link).toBe('/mes-reconfirmations');
    expect(await notes(users.owner, 'reconfirmation_requested')).toHaveLength(
      0,
    );
    await reconfirmations.accept(req.resource_id, users.v3);
    await reconfirmations.accept(req.resource_id, users.v3); // rejeu
    for (const member of [users.owner, users.manager])
      expect(await notes(member, 'reconfirmation_answered')).toHaveLength(1);
    expect(await notes(users.v3, 'reconfirmation_answered')).toHaveLength(0);

    // Désistement tardif (≤ 48 h) : équipe prévenue
    await prisma.task_slot.update({
      where: { id: A },
      data: {
        start: new Date(Date.now() + 5 * H),
        end: new Date(Date.now() + 8 * H),
      },
    });
    await apps.withdrawAssignment(mission.id, { reason: 'Malade' }, users.v3);
    const [late] = await notes(users.owner, 'late_withdrawal_review');
    expect(late.link).toBe(`/event/${eventId}/candidatures`);
    expect(late.body).not.toContain('Malade');

    // Annulation d'un créneau puis de l'événement
    await accepted(A, users.v2);
    const after = await prisma.task_slot.findUniqueOrThrow({
      where: { id: A },
    });
    await schedule.cancelSlot(
      A,
      { reason: 'Météo', version: after.version },
      users.owner,
    );
    expect(await notes(users.v2, 'engagement_cancelled')).toHaveLength(1);
    expect(await notes(users.owner, 'engagement_cancelled')).toHaveLength(0);
    const second = await tasks.createTask(
      eventId,
      {
        name: 'Accueil',
        description: 'Accueil',
        type: task_type.during,
        slots: [
          { start: at(11, 10), end: at(11, 12), capacity: 2 },
          { start: at(11, 13), end: at(11, 15), capacity: 2 },
        ],
      },
      users.owner,
    );
    await accepted(second.slots[0].id, users.v3);
    await accepted(second.slots[1].id, users.v3);
    await events.cancel(eventId, 'Arrêté préfectoral', users.owner);
    // Un seul avis par bénévole, même avec plusieurs missions
    expect(await notes(users.v3, 'event_cancelled')).toHaveLength(1);
    expect(await notes(users.v1, 'event_cancelled')).toHaveLength(1); // liste d'attente / proposition
    expect(barId).toBeGreaterThan(0);
  });

  it('demande sur un pointage : équipe prévenue ; traitement : bénévole prévenu', async () => {
    const { A } = await setup();
    const mission = await accepted(A, users.v1);
    await prisma.task_slot.update({
      where: { id: A },
      data: {
        start: new Date(Date.now() - 6 * H),
        end: new Date(Date.now() - 2 * H),
      },
    });
    await attendance.record(
      mission.id,
      { outcome: 'absent', absenceStatus: 'pending', expectedRecordId: null },
      users.owner,
    );
    const claim = await attendance.createClaim(
      mission.id,
      { kind: 'justification', message: 'Rendez-vous médical' },
      users.v1,
    );
    const [received] = await notes(users.manager, 'attendance_claim_received');
    expect(received.resource_id).toBe(claim.id);
    expect(received.body).not.toContain('médical');
    await attendance.resolveClaim(claim.id, { accepted: true }, users.manager);
    expect(await notes(users.v1, 'attendance_claim_resolved')).toHaveLength(1);
    expect(
      await notes(users.manager, 'attendance_claim_resolved'),
    ).toHaveLength(0);
  });

  it('idempotence : rejeu et écritures concurrentes → une seule notification', async () => {
    const item = {
      userId: users.v1.userId,
      kind: notification_kind.waitlist_offer,
      title: 'Test',
      body: 'Test',
      link: '/mes-candidatures',
      resourceType: 'test',
      resourceId: 1,
      eventId: null,
      dedupeKey: `test:${SUFFIX}`,
    };
    await Promise.all(
      Array.from({ length: 5 }, () =>
        prisma.$transaction((tx) => notify(tx, [item])),
      ),
    );
    await prisma.$transaction((tx) => notify(tx, [item]));
    expect(await notes(users.v1)).toHaveLength(1);
    // Lien externe refusé, auteur exclu
    await prisma.$transaction((tx) =>
      notify(
        tx,
        [
          { ...item, dedupeKey: 'ext', link: '//evil.example' },
          { ...item, dedupeKey: 'self' },
        ],
        users.v1.userId,
      ),
    );
    expect(await notes(users.v1)).toHaveLength(1);
  });

  it('lecture : pagination, compteur, marquage ; isolation entre comptes', async () => {
    await prisma.$transaction((tx) =>
      notify(
        tx,
        Array.from({ length: 5 }, (_, i) => ({
          userId: users.v2.userId,
          kind: notification_kind.application_accepted,
          title: `N${i}`,
          body: 'Corps',
          link: '/mes-candidatures',
          resourceType: 'test',
          resourceId: i,
          eventId: null,
          dedupeKey: `page:${i}`,
        })),
      ),
    );
    const page1 = await notifications.list(users.v2, { limit: 2 });
    expect(page1.items.map((n) => n.title)).toEqual(['N4', 'N3']);
    expect(page1.unread).toBe(5);
    const page2 = await notifications.list(users.v2, {
      limit: 2,
      cursor: page1.nextCursor!,
    });
    expect(page2.items.map((n) => n.title)).toEqual(['N2', 'N1']);
    const last = await notifications.list(users.v2, {
      limit: 2,
      cursor: page2.nextCursor!,
    });
    expect(last.nextCursor).toBeNull();

    // Un autre compte ne voit ni ne marque les notifications de v2
    expect((await notifications.list(users.v3, {})).items).toHaveLength(0);
    await expect(
      notifications.markRead(page1.items[0].id, users.v3),
    ).rejects.toThrow(NotFoundException);
    expect(await notifications.unreadCount(users.v2)).toBe(5);
    await notifications.markAllRead(users.v3);
    expect(await notifications.unreadCount(users.v2)).toBe(5);

    expect(await notifications.markRead(page1.items[0].id, users.v2)).toEqual({
      unread: 4,
    });
    // Idempotent
    expect(await notifications.markRead(page1.items[0].id, users.v2)).toEqual({
      unread: 4,
    });
    expect(
      (await notifications.list(users.v2, { unread: true })).items,
    ).toHaveLength(4);
    await notifications.markAllRead(users.v2);
    expect(await notifications.unreadCount(users.v2)).toBe(0);
  });
});
