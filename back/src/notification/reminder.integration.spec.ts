/**
 * Lot 5c — rappels automatiques (mission 24 h, proposition de place), préférences, validité au
 * moment de l'envoi, conservation. Base benevolink_test ; données posées directement en base pour
 * maîtriser les horaires. Envoi réel vers le Mailpit local pour un rappel (SMTP 127.0.0.1:1026).
 */
import { Test } from '@nestjs/testing';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  type notification_kind,
  task_slot_status,
  task_status,
  task_type,
  user_role,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { MailService } from 'src/mail/mail.service';
import { DEFAULT_MAIL_FROM } from 'src/mail/mail.config';
import { formatPeriod } from 'src/mail/templates';
import { EmailOutboxService } from './email-outbox.service';
import { NotificationService } from './notification.service';
import { notify } from './notify';
import { REMINDERS, ReminderService } from './reminder.service';

jest.setTimeout(30_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.5c.${SUFFIX}@test.fr`;
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const TZ = 'America/New_York';
const MAILPIT_API = process.env.MAILPIT_API ?? 'http://127.0.0.1:8026';
const SMTP_PORT = Number(process.env.MAILPIT_SMTP_PORT ?? 1026);
/** Instant à la seconde (colonnes DATETIME(0)) */
const fromNow = (ms: number) =>
  new Date(Math.floor((Date.now() + ms) / 1000) * 1000);

describe('Rappels, préférences et conservation (intégration)', () => {
  let prisma: PrismaService;
  let reminders: ReminderService;
  let notifications: NotificationService;
  let outbox: EmailOutboxService;
  let orgId: number;
  let addressId: number;
  let eventId: number;
  const users: Record<'owner' | 'v1' | 'v2' | 'v3', AuthUser> = {} as never;
  const ids = () => Object.values(users).map((u) => u.userId);

  const purge = async () => {
    const userIds = (
      await prisma.user.findMany({
        where: { mail: { contains: '.5c.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: userIds } },
      select: { id: true, address_id: true },
    });
    const eventIds = (
      await prisma.event.findMany({
        where: { organization_id: { in: orgs.map((o) => o.id) } },
        select: { id: true },
      })
    ).map((e) => e.id);
    const taskWhere = { task: { event_id: { in: eventIds } } };
    await prisma.notification.deleteMany({
      where: { user_id: { in: userIds } },
    });
    await prisma.waitlist_offer.deleteMany({ where: { slot: taskWhere } });
    await prisma.assignment_reconfirmation.deleteMany({
      where: { user_id: { in: userIds } },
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
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.address.deleteMany({
      where: { id: { in: [...new Set(orgs.map((o) => o.address_id))] } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  };

  /** Créneau de 2 h commençant dans `startIn` ms, sur une tâche dédiée. */
  const slot = async (startIn: number, evt = eventId) => {
    const start = fromNow(startIn);
    const end = new Date(start.getTime() + 2 * H);
    const task = await prisma.task.create({
      data: {
        name: `Accueil ${Math.random().toString(36).slice(2, 7)}`,
        description: 'Tâche de test 5c',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 2,
        start,
        end,
        event_id: evt,
        slot_task: [],
      },
    });
    return prisma.task_slot.create({
      data: { task_id: task.id, start, end, capacity: 2 },
      include: { task: true },
    });
  };

  /** Affectation active obtenue `assignedAgo` ms avant maintenant. */
  const mission = async (
    startIn: number,
    user: AuthUser,
    assignedAgo = 3 * DAY,
  ) => {
    const s = await slot(startIn);
    const a = await prisma.task_assign.create({
      data: {
        task_id: s.task_id,
        user_id: user.userId,
        slot_id: s.id,
        active_slot_id: s.id,
        slot_task: [],
        created_at: fromNow(-assignedAgo),
      },
    });
    return { slot: s, assignment: a };
  };

  /** Proposition de place en attente (offerte il y a `offeredAgo`, expire dans `expiresIn`). */
  const offer = async (
    user: AuthUser,
    offeredAgo: number,
    expiresIn: number,
    startIn = 2 * DAY,
  ) => {
    const s = await slot(startIn);
    const app = await prisma.user_apply_task.create({
      data: {
        task_id: s.task_id,
        user_id: user.userId,
        slot_id: s.id,
        active_slot_id: s.id,
        state: 'waitlisted',
        waitlisted_at: fromNow(-offeredAgo - H),
        slot_task: [],
      },
    });
    return prisma.waitlist_offer.create({
      data: {
        application_id: app.id,
        slot_id: s.id,
        offered_at: fromNow(-offeredAgo),
        expires_at: fromNow(expiresIn),
      },
    });
  };

  const notesOf = (user: AuthUser, kind?: notification_kind) =>
    prisma.notification.findMany({
      where: {
        user_id: user.userId,
        ...(kind ? { kind } : {}),
      },
      include: { email: true },
      orderBy: { id: 'asc' },
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [PrismaService, ReminderService, NotificationService],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    reminders = moduleRef.get(ReminderService);
    notifications = moduleRef.get(NotificationService);
    outbox = new EmailOutboxService(
      prisma,
      new MailService({
        transport: 'smtp',
        host: '127.0.0.1',
        port: SMTP_PORT,
        secure: false,
        from: DEFAULT_MAIL_FROM,
        appUrl: 'http://localhost:5173',
        retryDelayMs: 0,
      }),
    );
    await purge();
    for (const name of ['owner', 'v1', 'v2', 'v3'] as const) {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role: user_role.volunteer,
          email_verified_at: new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      users[name] = { userId: u.id, role: user_role.volunteer };
    }
    addressId = (
      await prisma.address.create({
        data: { city: 'Nancy', postal_code: '54000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 5c ${SUFFIX}`,
          description: 'Association de test 5c',
          user_id: users.owner.userId,
          address_id: addressId,
        },
      })
    ).id;
    eventId = (
      await prisma.event.create({
        data: {
          name: 'Marathon 5c',
          start: fromNow(-DAY),
          end: fromNow(10 * DAY),
          status: event_status.published,
          timezone: TZ,
          organization_id: orgId,
          address_id: addressId,
        },
      })
    ).id;
  });

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  beforeEach(async () => {
    await prisma.notification.deleteMany({ where: { user_id: { in: ids() } } });
    await prisma.notification_preference.deleteMany({
      where: { user_id: { in: ids() } },
    });
    // Engagements des tests précédents neutralisés
    await prisma.task_assign.updateMany({
      where: { user_id: { in: ids() } },
      data: { status: assignment_status.cancelled, active_slot_id: null },
    });
    await prisma.waitlist_offer.updateMany({
      where: { application: { user_id: { in: ids() } } },
      data: { status: waitlist_offer_status.cancelled },
    });
    // E-mails en attente d'autres suites : hors périmètre
    await prisma.email_outbox.updateMany({
      where: {
        status: { in: ['pending', 'sending'] },
        notification: { user_id: { notIn: ids() } },
      },
      data: { status: 'expired' },
    });
  });

  describe('rappel de mission', () => {
    it('24 h avant : rappel interne + e-mail, horaire dans le fuseau de l’événement, une seule fois', async () => {
      const { slot: s, assignment } = await mission(23 * H, users.v1);
      expect((await reminders.runDue()).missions).toBe(1);
      const [n] = await notesOf(users.v1, 'mission_reminder');
      expect(n).toMatchObject({
        resource_type: 'assignment',
        resource_id: assignment.id,
        link: '/mes-candidatures',
        event_id: eventId,
      });
      expect(n.body).toContain(formatPeriod(s.start, s.end, TZ));
      expect(n.body).toContain('Marathon 5c');
      expect(n.body).toContain(s.task.name);
      expect(n.email?.status).toBe('pending');
      // Passages suivants et passages concurrents : aucun doublon
      await reminders.runDue();
      await Promise.all([reminders.runDue(), reminders.runDue()]);
      expect(await notesOf(users.v1, 'mission_reminder')).toHaveLength(1);
    });

    it('concurrence : deux passages simultanés sur un rappel neuf → une notification, un e-mail', async () => {
      await mission(22 * H, users.v2);
      const runs = await Promise.all([
        reminders.missionReminders(),
        reminders.missionReminders(),
        reminders.missionReminders(),
      ]);
      expect(runs.reduce((a, b) => a + b, 0)).toBe(1);
      const rows = await notesOf(users.v2, 'mission_reminder');
      expect(rows).toHaveLength(1);
      expect(
        await prisma.email_outbox.count({
          where: { notification_id: rows[0].id },
        }),
      ).toBe(1);
    });

    it('affectation de dernière minute, mission lointaine, rattrapage dépassé : aucun rappel', async () => {
      await mission(20 * H, users.v1, H); // obtenue après l'échéance des 24 h
      await mission(30 * H, users.v2); // pas encore due
      await mission(REMINDERS.missionLeadMs - 4 * H, users.v3); // due il y a 4 h > 3 h
      expect((await reminders.runDue()).missions).toBe(0);
    });

    it('annulation, créneau annulé, événement annulé, reconfirmation en attente : aucun rappel', async () => {
      const a = await mission(23 * H, users.v1);
      await prisma.task_assign.update({
        where: { id: a.assignment.id },
        data: { status: assignment_status.cancelled, active_slot_id: null },
      });
      const b = await mission(23 * H, users.v2);
      await prisma.task_slot.update({
        where: { id: b.slot.id },
        data: { status: task_slot_status.cancelled },
      });
      const c = await mission(23 * H, users.v3);
      const change = await prisma.schedule_change.create({
        data: { event_id: eventId, slot_id: c.slot.id, scope: 'slot' },
      });
      await prisma.assignment_reconfirmation.create({
        data: {
          change_id: change.id,
          assignment_id: c.assignment.id,
          user_id: users.v3.userId,
          slot_id: c.slot.id,
          previous_start: c.slot.start,
          previous_end: c.slot.end,
          proposed_start: c.slot.start,
          proposed_end: c.slot.end,
          respond_before: c.slot.start,
        },
      });
      expect((await reminders.runDue()).missions).toBe(0);

      // Événement annulé
      const other = await prisma.event.create({
        data: {
          name: 'Annulé 5c',
          status: event_status.cancelled,
          organization_id: orgId,
          address_id: addressId,
        },
      });
      const s = await slot(23 * H, other.id);
      await prisma.task_assign.create({
        data: {
          task_id: s.task_id,
          user_id: users.owner.userId,
          slot_id: s.id,
          active_slot_id: s.id,
          slot_task: [],
          created_at: fromNow(-3 * DAY),
        },
      });
      expect((await reminders.runDue()).missions).toBe(0);
    });

    it('report après création : e-mail non envoyé (OBSOLETE), nouveau rappel pour le nouvel horaire', async () => {
      const { slot: s } = await mission(23 * H, users.v1);
      await reminders.runDue();
      const moved = new Date(s.start.getTime() + 30 * MIN);
      await prisma.task_slot.update({
        where: { id: s.id },
        data: { start: moved, end: new Date(moved.getTime() + 2 * H) },
      });
      await outbox.processDue();
      const [first] = await notesOf(users.v1, 'mission_reminder');
      expect(first.email).toMatchObject({
        status: 'skipped',
        last_error: 'OBSOLETE',
      });
      // Nouvel horaire toujours dans la fenêtre : rappel distinct (clé = début du créneau)
      expect((await reminders.runDue()).missions).toBe(1);
      const after = await notesOf(users.v1, 'mission_reminder');
      expect(after).toHaveLength(2);
      expect(after[1].body).toContain(
        formatPeriod(moved, new Date(moved.getTime() + 2 * H), TZ),
      );
    });

    it('annulation entre création et envoi : e-mail écarté', async () => {
      const { assignment } = await mission(23 * H, users.v2);
      await reminders.runDue();
      await prisma.task_assign.update({
        where: { id: assignment.id },
        data: { status: assignment_status.cancelled, active_slot_id: null },
      });
      await outbox.processDue();
      const [n] = await notesOf(users.v2, 'mission_reminder');
      expect(n.email?.last_error).toBe('OBSOLETE');
    });
  });

  describe('rappel de proposition de place', () => {
    it('1 h avant l’expiration, une seule fois ; offres courtes ou trop proches : aucun', async () => {
      const ok = await offer(users.v1, 4 * H, 45 * MIN);
      await offer(users.v2, 2 * H, 30 * MIN); // offre de 2 h 30 < 3 h
      await offer(users.v3, 5 * H, 10 * MIN); // expire dans moins de 15 min
      expect((await reminders.runDue()).offers).toBe(1);
      await reminders.runDue();
      const [n] = await notesOf(users.v1, 'waitlist_offer_reminder');
      expect(n).toMatchObject({
        resource_type: 'waitlist_offer',
        resource_id: ok.id,
      });
      expect(n.body).toContain('Réponse attendue avant');
      expect(await notesOf(users.v2)).toHaveLength(0);
      expect(await notesOf(users.v3)).toHaveLength(0);
    });

    it('offre acceptée avant l’envoi : e-mail écarté ; créneau commencé : aucun rappel', async () => {
      const o = await offer(users.v1, 4 * H, 45 * MIN);
      await reminders.runDue();
      await prisma.waitlist_offer.update({
        where: { id: o.id },
        data: { status: waitlist_offer_status.accepted },
      });
      await outbox.processDue();
      const [n] = await notesOf(users.v1, 'waitlist_offer_reminder');
      expect(n.email?.last_error).toBe('OBSOLETE');

      await offer(users.v2, 4 * H, 45 * MIN, 10 * MIN); // créneau dans 10 min
      expect((await reminders.runDue()).offers).toBe(0);
    });
  });

  describe('préférences', () => {
    it('valeurs par défaut, mise à jour partielle, isolation entre comptes', async () => {
      expect(await notifications.getPreferences(users.v1)).toEqual({
        missionReminderEmail: true,
        offerReminderEmail: true,
        infoEmail: true,
        infoInApp: true,
        // Lot 8 (6.8) : favoris et suivis — internes activés, rappel et e-mails désactivés
        followedPublication: true,
        favoriteSeat: true,
        favoriteChange: true,
        favoriteReminder: false,
        discoveryEmail: false,
      });
      await notifications.updatePreferences(users.v1, {
        missionReminderEmail: false,
      });
      expect(await notifications.getPreferences(users.v1)).toMatchObject({
        missionReminderEmail: false,
        offerReminderEmail: true,
      });
      expect(
        (await notifications.getPreferences(users.v2)).missionReminderEmail,
      ).toBe(true);
    });

    it('rappels par e-mail désactivés : notification interne seule', async () => {
      await notifications.updatePreferences(users.v1, {
        missionReminderEmail: false,
      });
      await mission(23 * H, users.v1);
      await reminders.runDue();
      const [n] = await notesOf(users.v1, 'mission_reminder');
      expect(n.email).toBeNull();
    });

    it('désactivée après création de l’e-mail : non envoyé (PREFERENCE_OFF)', async () => {
      await offer(users.v2, 4 * H, 45 * MIN);
      await reminders.runDue();
      await notifications.updatePreferences(users.v2, {
        offerReminderEmail: false,
      });
      await outbox.processDue();
      const [n] = await notesOf(users.v2, 'waitlist_offer_reminder');
      expect(n.email).toMatchObject({
        status: 'skipped',
        last_error: 'PREFERENCE_OFF',
      });
    });

    it('informations facultatives : interne désactivable ; engagements jamais désactivables', async () => {
      await notifications.updatePreferences(users.v3, {
        infoInApp: false,
        infoEmail: false,
        missionReminderEmail: false,
        offerReminderEmail: false,
      });
      const base = {
        userId: users.v3.userId,
        body: 'Test',
        link: '/mes-candidatures',
        resourceType: 'test',
        resourceId: 1,
        eventId: null,
      };
      await prisma.$transaction((tx) =>
        notify(tx, [
          {
            ...base,
            kind: 'application_received',
            title: 'Info',
            dedupeKey: `info:${SUFFIX}`,
          },
          {
            ...base,
            kind: 'engagement_cancelled',
            title: 'Annulation',
            dedupeKey: `cancel:${SUFFIX}`,
          },
        ]),
      );
      const rows = await notesOf(users.v3);
      expect(rows.map((r) => r.kind)).toEqual(['engagement_cancelled']);
      expect(rows[0].email?.status).toBe('pending');

      // Infos internes actives mais e-mail d'information coupé
      await notifications.updatePreferences(users.v3, { infoInApp: true });
      await prisma.$transaction((tx) =>
        notify(tx, [
          {
            ...base,
            kind: 'reconfirmation_answered',
            title: 'Info 2',
            dedupeKey: `info2:${SUFFIX}`,
          },
        ]),
      );
      const [info] = await notesOf(users.v3, 'reconfirmation_answered');
      expect(info.email).toBeNull();
    });
  });

  describe('envoi Mailpit', () => {
    it('rappel de mission envoyé : objet, horaire dans le fuseau, lien vers les missions', async () => {
      const res = await fetch(`${MAILPIT_API}/api/v1/info`).catch(() => null);
      if (!res?.ok)
        throw new Error(
          `Mailpit injoignable (${MAILPIT_API}) : docker compose --profile mail up -d mailpit`,
        );
      const { slot: s } = await mission(23 * H, users.v3);
      await reminders.runDue();
      expect((await outbox.processDue()).sent).toBe(1);
      const query = encodeURIComponent(`to:"${mailOf('v3')}"`);
      const search = (await (
        await fetch(`${MAILPIT_API}/api/v1/search?query=${query}`)
      ).json()) as { messages: { ID: string; Subject: string }[] };
      const msg = search.messages.find((m) => m.Subject.includes('mission'));
      expect(msg?.Subject).toBe(
        'Rappel : votre mission approche — Marathon 5c',
      );
      const body = (await (
        await fetch(`${MAILPIT_API}/api/v1/message/${msg!.ID}`)
      ).json()) as { Text: string };
      expect(body.Text).toContain(formatPeriod(s.start, s.end, TZ));
      expect(body.Text).toContain(`(${TZ})`);
      expect(body.Text).toContain('http://localhost:5173/mes-candidatures');
      await fetch(`${MAILPIT_API}/api/v1/messages`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ IDs: search.messages.map((m) => m.ID) }),
      });
    });
  });

  describe('actions traitées ou expirées (lot 5d)', () => {
    /** Notification d'action directe (comme celle écrite par le service métier). */
    const actionNote = (
      user: AuthUser,
      kind: notification_kind,
      resourceId: number,
      key: string,
    ) =>
      prisma.$transaction((tx) =>
        notify(tx, [
          {
            userId: user.userId,
            kind,
            title: key,
            body: 'Test',
            link: '/mes-candidatures',
            resourceType: 'test',
            resourceId,
            eventId: null,
            dedupeKey: `${key}:${SUFFIX}`,
          },
        ]),
      );

    it('historique : action encore possible, puis signalée traitée ou expirée ; information = null', async () => {
      const o = await offer(users.v1, H, 5 * H);
      await actionNote(users.v1, 'waitlist_offer', o.id, 'offer-open');
      await actionNote(users.v1, 'application_accepted', 1, 'info');
      let page = await notifications.list(users.v1, {});
      const byTitle = (t: string) =>
        page.items.find((n) => n.title === t)?.actionable;
      expect(byTitle('offer-open')).toBe(true);
      expect(byTitle('info')).toBeNull();
      expect(page.items[0]).not.toHaveProperty('dedupe_key');

      await prisma.waitlist_offer.update({
        where: { id: o.id },
        data: { expires_at: fromNow(-MIN) },
      });
      page = await notifications.list(users.v1, {});
      expect(byTitle('offer-open')).toBe(false);
      // Toujours dans l'historique et le compteur
      expect(page.items).toHaveLength(2);
      expect(page.unread).toBe(2);
    });

    it('e-mail d’action traitée avant l’envoi : écarté (OBSOLETE) ; information envoyée', async () => {
      const o = await offer(users.v2, H, 5 * H);
      await actionNote(users.v2, 'waitlist_offer', o.id, 'offer-done');
      await actionNote(users.v2, 'application_denied', 1, 'denied');
      await prisma.waitlist_offer.update({
        where: { id: o.id },
        data: { status: waitlist_offer_status.declined },
      });
      const run = await outbox.processDue();
      expect(run.sent).toBe(1);
      const rows = await notesOf(users.v2);
      expect(
        rows.find((n) => n.kind === 'waitlist_offer')?.email,
      ).toMatchObject({ status: 'skipped', last_error: 'OBSOLETE' });
      expect(
        rows.find((n) => n.kind === 'application_denied')?.email?.status,
      ).toBe('sent');
      const query = encodeURIComponent(`to:"${mailOf('v2')}"`);
      const found = (await (
        await fetch(`${MAILPIT_API}/api/v1/search?query=${query}`)
      ).json()) as { messages: { ID: string }[] };
      await fetch(`${MAILPIT_API}/api/v1/messages`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ IDs: found.messages.map((m) => m.ID) }),
      });
    });
  });

  describe('conservation', () => {
    it('purge à 90 jours ; e-mail en cours et demande d’examen non lue conservés', async () => {
      const mk = (
        kind: 'application_accepted' | 'late_withdrawal_review',
        ageDays: number,
        key: string,
        read = false,
      ) =>
        prisma.notification.create({
          data: {
            user_id: users.owner.userId,
            kind,
            title: key,
            body: 'Test',
            link: '/mes-candidatures',
            resource_type: 'test',
            resource_id: 1,
            dedupe_key: `${key}:${SUFFIX}`,
            created_at: fromNow(-ageDays * DAY),
            read_at: read ? new Date() : null,
          },
        });
      const recent = await mk('application_accepted', 10, 'recent');
      const old = await mk('application_accepted', 100, 'old', true);
      const oldPending = await mk('application_accepted', 100, 'pending');
      await prisma.email_outbox.create({
        data: { notification_id: oldPending.id, status: 'pending' },
      });
      const oldSent = await mk('application_accepted', 100, 'sent');
      await prisma.email_outbox.create({
        data: { notification_id: oldSent.id, status: 'sent' },
      });
      const review = await mk('late_withdrawal_review', 100, 'review');
      const reviewRead = await mk('late_withdrawal_review', 100, 'rr', true);
      const reviewAncient = await mk('late_withdrawal_review', 400, 'ancient');

      await reminders.purge();
      const left = (
        await prisma.notification.findMany({
          where: { user_id: users.owner.userId },
          select: { id: true },
        })
      ).map((n) => n.id);
      expect(left.sort()).toEqual([recent.id, oldPending.id, review.id].sort());
      for (const gone of [old, oldSent, reviewRead, reviewAncient])
        expect(left).not.toContain(gone.id);
      expect(
        await prisma.email_outbox.count({
          where: { notification_id: oldSent.id },
        }),
      ).toBe(0);
    });
  });
});
