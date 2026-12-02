/**
 * Lot 5a — notifications internes : création par les opérations métier, destinataires,
 * idempotence (rejeu et concurrence), absence de notification sur échec, lecture et isolation.
 * Base benevolink_test, vrais services et Prisma.
 * Lot 5b — e-mails (outbox) : envoi réel vers le Mailpit local (SMTP 127.0.0.1:1026, API :8026,
 * surcharges MAILPIT_SMTP_PORT / MAILPIT_API) ; seuls les messages des comptes de test sont lus
 * puis supprimés de Mailpit.
 */
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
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
import { ApplicationService } from 'src/application/application.service';
import { WaitlistService } from 'src/application/waitlist.service';
import { WithdrawalService } from 'src/application/withdrawal.service';
import { ApplicationQueryService } from 'src/application/application-query.service';
import { AttendanceService } from 'src/attendance/attendance.service';
import { NotificationService } from './notification.service';
import { notify } from './notify';
import { EmailOutboxService, OUTBOX } from './email-outbox.service';
import { MailService } from 'src/mail/mail.service';
import { DEFAULT_MAIL_FROM, type MailConfig } from 'src/mail/mail.config';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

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
  let waitlists: WaitlistService;
  let withdrawals: WithdrawalService;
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
        category: 'Autre',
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
        RewardSyncService,
        ScheduleService,
        ReconfirmationService,
        ApplicationService,
        WaitlistService,
        WithdrawalService,
        ApplicationQueryService,
        AttendanceService,
        NotificationService,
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
    reconfirmations = moduleRef.get(ReconfirmationService);
    apps = moduleRef.get(ApplicationService);
    waitlists = moduleRef.get(WaitlistService);
    withdrawals = moduleRef.get(WithdrawalService);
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
    const offer = await waitlists.offerSeat(B, {}, users.owner);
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
    await withdrawals.withdrawAssignment(
      mission.id,
      { reason: 'Malade' },
      users.v3,
    );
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
        category: 'Autre',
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

  // -------------------------------------------------------------------------------------------
  // Lot 5b — e-mails transactionnels (outbox)
  // -------------------------------------------------------------------------------------------
  const MAILPIT_API = process.env.MAILPIT_API ?? 'http://127.0.0.1:8026';
  const SMTP_OK = Number(process.env.MAILPIT_SMTP_PORT ?? 1026);
  /** Port sans serveur : SMTP indisponible */
  const SMTP_DOWN = 1;
  const mailConfig = (port: number): MailConfig => ({
    transport: 'smtp',
    host: '127.0.0.1',
    port,
    secure: false,
    from: DEFAULT_MAIL_FROM,
    appUrl: 'http://localhost:5173',
    retryDelayMs: 0,
  });
  const outboxWith = (port: number) =>
    new EmailOutboxService(prisma, new MailService(mailConfig(port)));
  const later = (ms: number) => new Date(Date.now() + ms);

  const outboxOf = (user: AuthUser) =>
    prisma.email_outbox.findMany({
      where: { notification: { user_id: user.userId } },
      include: { notification: true },
      orderBy: { id: 'asc' },
    });

  interface MailpitSummary {
    ID: string;
    Subject: string;
    To: { Address: string }[];
    MessageID: string;
  }
  const mailpitTo = async (address: string) => {
    const query = encodeURIComponent(`to:"${address}"`);
    const res = await fetch(`${MAILPIT_API}/api/v1/search?query=${query}`);
    return ((await res.json()) as { messages: MailpitSummary[] }).messages;
  };
  const mailpit = (user: keyof typeof users) => mailpitTo(mailOf(user));
  const mailpitBody = async (id: string) =>
    (await (await fetch(`${MAILPIT_API}/api/v1/message/${id}`)).json()) as {
      Text: string;
      HTML: string;
      Attachments: unknown[];
    };
  const mailpitDelete = async (ids: string[]) => {
    if (ids.length)
      await fetch(`${MAILPIT_API}/api/v1/messages`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ IDs: ids }),
      });
  };
  /** Supprime de Mailpit les seuls messages adressés aux comptes de test. */
  const clearMailpit = async () => {
    const lists = await Promise.all(
      (Object.keys(users) as (keyof typeof users)[]).map(mailpit),
    );
    await mailpitDelete(lists.flatMap((list) => list.map((m) => m.ID)));
  };

  describe('Lot 5b — e-mails', () => {
    beforeAll(async () => {
      const res = await fetch(`${MAILPIT_API}/api/v1/info`).catch(() => null);
      if (!res?.ok)
        throw new Error(
          `Mailpit injoignable (${MAILPIT_API}) : docker compose --profile mail up -d mailpit`,
        );
    });

    beforeEach(async () => {
      // E-mails en attente laissés par d'autres suites (benevolink_test) : hors périmètre
      await prisma.email_outbox.updateMany({
        where: {
          status: { in: ['pending', 'sending'] },
          notification: {
            user_id: { notIn: Object.values(users).map((u) => u.userId) },
          },
        },
        data: { status: 'expired' },
      });
      await clearMailpit();
    });

    afterAll(async () => {
      await clearMailpit();
      await prisma.user.updateMany({
        where: { id: { in: Object.values(users).map((u) => u.userId) } },
        data: { email_verified_at: new Date(), deleted_at: null },
      });
    });

    it('intention écrite avec la notification ; échec métier = aucune ; rejeu = aucune nouvelle', async () => {
      const { A, B } = await setup();
      const app = await apps.apply(A, {}, users.v1);
      for (const member of [users.owner, users.manager]) {
        const rows = await outboxOf(member);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ status: 'pending', attempts: 0 });
        expect(rows[0].notification.kind).toBe('application_received');
      }
      expect(await outboxOf(users.v1)).toHaveLength(0); // auteur exclu

      await apps.decide(app.id, { decision: 'accept' }, users.manager);
      await apps.decide(app.id, { decision: 'accept' }, users.manager); // rejeu
      expect(await outboxOf(users.v1)).toHaveLength(1);

      await accepted(B, users.v2);
      const before = await prisma.email_outbox.count();
      const err = await apps.apply(B, {}, users.v3).catch((e) => e);
      expect(codeOf(err)).toBe('SLOT_FULL');
      expect(await prisma.email_outbox.count()).toBe(before);

      // Notification déjà présente sans e-mail (antérieure au lot 5b) : le rejeu n'en crée pas
      await prisma.email_outbox.deleteMany({
        where: { notification: { user_id: users.v1.userId } },
      });
      await apps.decide(app.id, { decision: 'accept' }, users.manager);
      expect(await outboxOf(users.v1)).toHaveLength(0);
    });

    it('annulation : motif dans l’e-mail ; annulation déjà traitée = aucune nouvelle intention', async () => {
      const { A } = await setup();
      await accepted(A, users.v1);
      const version = async () =>
        (await prisma.task_slot.findUniqueOrThrow({ where: { id: A } }))
          .version;
      await schedule.cancelSlot(
        A,
        { reason: 'Pluie annoncée', version: await version() },
        users.owner,
      );
      const [row] = (await outboxOf(users.v1)).filter(
        (r) => r.notification.kind === 'engagement_cancelled',
      );
      expect(row.details).toEqual(['Motif : Pluie annoncée']);
      const count = await prisma.email_outbox.count();
      await schedule
        .cancelSlot(
          A,
          { reason: 'Encore', version: await version() },
          users.owner,
        )
        .catch(() => undefined);
      expect(await prisma.email_outbox.count()).toBe(count);
    });

    it('envoi Mailpit : destinataire, objet, texte, lien vers le front, HTML échappé, aucun jeton ni pièce jointe', async () => {
      await prisma.$transaction((tx) =>
        notify(tx, [
          {
            userId: users.v2.userId,
            kind: notification_kind.application_accepted, // information (une action fictive serait écartée : OBSOLETE)
            title: 'Une place vous est proposée',
            body: 'Créneau <b>Bar</b> : acceptez avant demain.',
            link: '/mes-candidatures',
            resourceType: 'test',
            resourceId: 1,
            eventId: null,
            dedupeKey: `mail:${SUFFIX}:content`,
            emailDetails: ['Motif : <script>alert(1)</script>'],
          },
        ]),
      );
      const run = await outboxWith(SMTP_OK).processDue();
      expect(run.sent).toBe(1);
      const [row] = await outboxOf(users.v2);
      expect(row).toMatchObject({
        status: 'sent',
        attempts: 1,
        last_error: null,
      });
      const [msg] = await mailpit('v2');
      expect(msg.To.map((t) => t.Address)).toEqual([mailOf('v2')]);
      expect(msg.Subject).toBe('Une place vous est proposée');
      expect(msg.MessageID).toBe(`outbox-${row.id}@benevolink.local`);
      const body = await mailpitBody(msg.ID);
      expect(body.Attachments).toHaveLength(0);
      expect(body.Text).toContain('Bonjour v2,');
      expect(body.Text).toContain(
        'Voir mes candidatures : http://localhost:5173/mes-candidatures',
      );
      expect(body.HTML).toContain(
        'href="http://localhost:5173/mes-candidatures"',
      );
      expect(body.HTML).not.toContain('<script>');
      expect(body.HTML).not.toContain('<b>Bar</b>');
      expect(body.HTML).toContain('&lt;script&gt;');
      expect(`${body.Text} ${body.HTML}`).not.toMatch(/token=|jeton/i);
    });

    it('SMTP indisponible puis rétabli : tentatives espacées, limitées, état exploitable', async () => {
      await prisma.$transaction((tx) =>
        notify(tx, [
          {
            userId: users.v3.userId,
            kind: notification_kind.application_accepted,
            title: 'Candidature acceptée',
            body: 'Test',
            link: '/mes-candidatures',
            resourceType: 'test',
            resourceId: 2,
            eventId: null,
            dedupeKey: `mail:${SUFFIX}:smtp`,
          },
        ]),
      );
      const down = outboxWith(SMTP_DOWN);
      expect((await down.processDue()).retried).toBe(1);
      let [row] = await outboxOf(users.v3);
      expect(row).toMatchObject({ status: 'pending', attempts: 1 });
      expect(row.last_error).toMatch(/^[A-Z_:0-9]+$/); // code technique seul
      expect(row.next_attempt_at.getTime()).toBeGreaterThan(
        Date.now() + 50_000,
      );
      // Pas de nouvelle tentative avant le délai
      expect((await down.processDue()).retried).toBe(0);

      // Rétabli : envoyé au passage qui suit l'échéance
      const up = outboxWith(SMTP_OK);
      const run = await up.processDue(later(OUTBOX.backoffMs[0] + 5_000));
      expect(run.sent).toBe(1);
      [row] = await outboxOf(users.v3);
      expect(row).toMatchObject({ status: 'sent', attempts: 2 });
      expect(await mailpit('v3')).toHaveLength(1);

      // Échecs répétés : abandon au nombre maximal de tentatives
      await prisma.email_outbox.update({
        where: { id: row.id },
        data: {
          status: 'pending',
          attempts: OUTBOX.maxAttempts - 1,
          next_attempt_at: new Date(Date.now() - 1000),
        },
      });
      expect((await down.processDue()).failed).toBe(1);
      [row] = await outboxOf(users.v3);
      expect(row).toMatchObject({
        status: 'failed',
        attempts: OUTBOX.maxAttempts,
      });
      expect((await up.processDue(later(24 * H))).sent).toBe(0);
    });

    it('redémarrage : envoi interrompu repris après la réservation ; concurrence : un seul envoi par e-mail', async () => {
      const items = Array.from({ length: 6 }, (_, i) => ({
        userId: users.v1.userId,
        kind: notification_kind.application_denied,
        title: `Concurrence ${i}`,
        body: 'Test',
        link: '/mes-candidatures',
        resourceType: 'test',
        resourceId: 100 + i,
        eventId: null,
        dedupeKey: `mail:${SUFFIX}:conc:${i}`,
      }));
      await prisma.$transaction((tx) => notify(tx, items));
      // Arrêt brutal simulé : e-mail resté « sending », réservation encore valide
      const [first] = await outboxOf(users.v1);
      await prisma.email_outbox.update({
        where: { id: first.id },
        data: {
          status: 'sending',
          attempts: 1,
          claim_token: 'crashed',
          locked_until: later(60_000),
        },
      });
      const runs = await Promise.all([
        outboxWith(SMTP_OK).processDue(),
        outboxWith(SMTP_OK).processDue(),
        outboxWith(SMTP_OK).processDue(),
      ]);
      expect(runs.reduce((n, r) => n + r.sent, 0)).toBe(5);
      const stuck = await prisma.email_outbox.findUniqueOrThrow({
        where: { id: first.id },
      });
      expect(stuck.status).toBe('sending');
      // Réservation expirée : repris par le traitement redémarré
      const resumed = await outboxWith(SMTP_OK).processDue(
        later(OUTBOX.lockMs + 5_000),
      );
      expect(resumed.sent).toBe(1);
      const rows = await outboxOf(users.v1);
      expect(
        rows.every((r) => r.status === 'sent' && r.claim_token === null),
      ).toBe(true);
      const received = await mailpit('v1');
      expect(received).toHaveLength(6);
      expect(new Set(received.map((m) => m.Subject)).size).toBe(6);
    });

    it('adresse non vérifiée, compte supprimé, adresse changée, intention trop ancienne', async () => {
      const item = (user: AuthUser, key: string) => ({
        userId: user.userId,
        kind: notification_kind.attendance_claim_resolved,
        title: 'Demande traitée',
        body: 'Test',
        link: '/mes-candidatures',
        resourceType: 'test',
        resourceId: 3,
        eventId: null,
        dedupeKey: `mail:${SUFFIX}:${key}`,
      });
      await prisma.$transaction((tx) =>
        notify(tx, [
          item(users.v1, 'unverified'),
          item(users.v2, 'deleted'),
          item(users.v3, 'changed'),
          item(users.manager, 'old'),
        ]),
      );
      await prisma.user.update({
        where: { id: users.v1.userId },
        data: { email_verified_at: null },
      });
      await prisma.user.update({
        where: { id: users.v2.userId },
        data: { deleted_at: new Date() },
      });
      const newMail = `v3-new.5a.${SUFFIX}@test.fr`;
      await prisma.user.update({
        where: { id: users.v3.userId },
        data: { mail: newMail },
      });
      await prisma.email_outbox.updateMany({
        where: { notification: { user_id: users.manager.userId } },
        data: { created_at: new Date(Date.now() - OUTBOX.maxAgeMs - H) },
      });
      try {
        const run = await outboxWith(SMTP_OK).processDue();
        expect(run).toMatchObject({ sent: 1, skipped: 2, expired: 1 });
        expect((await outboxOf(users.v1))[0]).toMatchObject({
          status: 'skipped',
          last_error: 'EMAIL_UNVERIFIED',
        });
        expect((await outboxOf(users.v2))[0]).toMatchObject({
          status: 'skipped',
          last_error: 'ACCOUNT_DELETED',
        });
        expect((await outboxOf(users.manager))[0].status).toBe('expired');
        expect(await mailpit('v3')).toHaveLength(0);
        const found = await mailpitTo(newMail);
        expect(found).toHaveLength(1);
        await mailpitDelete(found.map((m) => m.ID));
      } finally {
        await prisma.user.updateMany({
          where: { id: { in: [users.v1.userId, users.v2.userId] } },
          data: { email_verified_at: new Date(), deleted_at: null },
        });
        await prisma.user.update({
          where: { id: users.v3.userId },
          data: { mail: mailOf('v3') },
        });
      }
    });
  });
});
