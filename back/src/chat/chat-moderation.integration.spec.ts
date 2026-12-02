/**
 * Lots 7h-7i — modération événementielle, exclusion, signalements, administration, suspension,
 * purge J+7 et conservation des preuves. Base benevolink_test, vrais services et Prisma.
 */
import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import type { Socket } from 'socket.io';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  task_status,
  task_type,
  user_role,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { SessionService } from 'src/auth/session.service';
import { FileStorageService } from 'src/antivirus/file-storage.service';
import { ApplicationService } from 'src/application/application.service';
import { WaitlistService } from 'src/application/waitlist.service';
import { WithdrawalService } from 'src/application/withdrawal.service';
import { ApplicationQueryService } from 'src/application/application-query.service';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { ChatAccessService } from './chat-access.service';
import { ChatService } from './chat.service';
import { ChatMessageService } from './chat-message.service';
import { ChatPresenceService } from './chat-presence.service';
import { ChatRealtimeService } from './chat-realtime.service';
import { ChatModerationService } from './chat-moderation.service';
import { ChatReportService } from './chat-report.service';
import { ChatReportAdminService } from './chat-report-admin.service';
import { ChatPurgeService } from './chat-purge.service';
import { anonymizeChatRoles } from './chat-anonymize';

jest.setTimeout(60_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.7h.${SUFFIX}@test.fr`;
const H = 3_600_000;
const D = 24 * H;
const ago = (ms: number) =>
  new Date(Math.floor((Date.now() - ms) / 1000) * 1000);
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('Échec attendu');
};
let seq = 0;
const cid = () => `t7h-${SUFFIX}-${++seq}`.slice(0, 36);

type Name = 'owner' | 'manager' | 'co' | 'co2' | 'v1' | 'v2' | 'v3' | 'admin';

describe('Chat — modération, signalements, purge (intégration)', () => {
  let prisma: PrismaService;
  let messages: ChatMessageService;
  let moderation: ChatModerationService;
  let reports: ChatReportService;
  let reportAdmin: ChatReportAdminService;
  let purger: ChatPurgeService;
  let access: ChatAccessService;
  let realtime: ChatRealtimeService;
  let sessions: SessionService;
  let applications: ApplicationService;
  let storage: FileStorageService;
  let resource: ResourceAccessService;
  let chatService: ChatService;
  let orgA: number;
  let addressId: number;
  const users: Record<Name, AuthUser> = {} as never;

  const purgeAll = async () => {
    const userIds = (
      await prisma.user.findMany({
        where: { mail: { contains: '.7h.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: userIds } },
      select: { id: true, address_id: true },
    });
    const evts = (
      await prisma.event.findMany({
        where: { organization_id: { in: orgs.map((o) => o.id) } },
        select: { id: true },
      })
    ).map((e) => e.id);
    const taskWhere = { task: { event_id: { in: evts } } };
    const keys = await prisma.chat_evidence.findMany({
      where: { event_id: { in: evts }, storage_key: { not: null } },
      select: { storage_key: true },
    });
    for (const k of keys)
      await storage.remove('evidence', k.storage_key!).catch(() => undefined);
    await prisma.chat_evidence.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.chat_moderation.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.account_suspension.deleteMany({
      where: { user_id: { in: userIds } },
    });
    await prisma.admin_action_log.deleteMany({
      where: { actor_id: { in: userIds } },
    });
    await prisma.chat_member_state.deleteMany({
      where: { user_id: { in: userIds } },
    });
    await prisma.notification.deleteMany({
      where: { user_id: { in: userIds } },
    });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.event.deleteMany({ where: { id: { in: evts } } });
    await prisma.organization_manager.deleteMany({
      where: { organization_id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.organization.deleteMany({
      where: { id: { in: orgs.map((o) => o.id) } },
    });
    await prisma.address.deleteMany({
      where: { id: { in: orgs.map((o) => o.address_id) } },
    });
    await prisma.profil.deleteMany({ where: { user_id: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  };

  interface Ev {
    id: number;
    roomId: number;
    taskId: number;
    slotId: number;
    pastSlotId: number;
  }

  const makeEvent = async (): Promise<Ev> => {
    const start = ago(H);
    const end = ago(-6 * H);
    const event = await prisma.event.create({
      data: {
        name: 'Fête 7h',
        description: 'Test 7h',
        address_id: addressId,
        organization_id: orgA,
        status: event_status.in_progress,
        start: ago(4 * H),
        end,
        principal_organizer_id: users.owner.userId,
        chat_room: { create: {} },
      },
      include: { chat_room: true },
    });
    const task = await prisma.task.create({
      data: {
        name: 'Accueil 7h',
        description: 'Mission',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 5,
        start: ago(4 * H),
        end,
        event_id: event.id,
        slot_task: [],
      },
    });
    const slot = await prisma.task_slot.create({
      data: { task_id: task.id, start, end, capacity: 5 },
    });
    const past = await prisma.task_slot.create({
      data: {
        task_id: task.id,
        start: ago(4 * H),
        end: ago(2 * H),
        capacity: 5,
      },
    });
    const e = {
      id: event.id,
      roomId: event.chat_room!.id,
      taskId: task.id,
      slotId: slot.id,
      pastSlotId: past.id,
    };
    for (const v of [users.v1, users.v2, users.v3]) await assign(e, v, slot.id);
    await prisma.event_co_organizer.create({
      data: {
        event_id: e.id,
        user_id: users.co.userId,
        active_user_id: users.co.userId,
        designated_by_id: users.owner.userId,
      },
    });
    return e;
  };

  const assign = (e: { taskId: number }, user: AuthUser, slotId: number) =>
    prisma.task_assign.create({
      data: {
        task_id: e.taskId,
        slot_id: slotId,
        user_id: user.userId,
        active_slot_id: slotId,
        status: assignment_status.active,
        slot_task: [],
      },
    });

  const say = (e: Ev, user: AuthUser, body: string) =>
    messages.send(e.roomId, user, { clientId: cid(), body });

  const notes = (user: AuthUser, kind: string) =>
    prisma.notification.findMany({
      where: { user_id: user.userId, kind: kind as never },
      include: { email: true },
    });

  const fakeSockets = (roomId: number, list: AuthUser[]) => {
    const sockets = list.map((u, i) => ({
      id: `s7h${i}`,
      data: {
        userId: u.userId,
        role: u.role,
        expiresAt: Date.now() + H,
        rooms: new Map([[roomId, 0]]),
      },
      emitted: [] as { event: string; payload: unknown }[],
      disconnected: false,
      emit(event: string, payload?: unknown) {
        this.emitted.push({ event, payload });
        return true;
      },
      leave: jest.fn(),
      disconnect() {
        this.disconnected = true;
      },
    }));
    const byUser = new Map<string, Set<string>>();
    for (const s of sockets) {
      const ch = `user:${s.data.userId}`;
      byUser.set(ch, new Set([...(byUser.get(ch) ?? []), s.id]));
    }
    realtime.attach({
      adapter: {
        rooms: new Map([
          [`room:${roomId}`, new Set(sockets.map((s) => s.id))],
          ...byUser,
        ]),
      },
      sockets: new Map(sockets.map((s) => [s.id, s as unknown as Socket])),
      to: () => ({ emit: () => true }),
    } as never);
    return sockets;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ResourceAccessService,
        SessionService,
        ChatAccessService,
        ChatService,
        ChatPresenceService,
        ChatRealtimeService,
        ChatMessageService,
        ChatModerationService,
        ChatReportService,
        ChatReportAdminService,
        ChatPurgeService,
        FileStorageService,
        ApplicationService,
        WaitlistService,
        WithdrawalService,
        ApplicationQueryService,
        KarmaService,
        BadgeService,
        ReviewService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    messages = moduleRef.get(ChatMessageService);
    moderation = moduleRef.get(ChatModerationService);
    reports = moduleRef.get(ChatReportService);
    reportAdmin = moduleRef.get(ChatReportAdminService);
    purger = moduleRef.get(ChatPurgeService);
    access = moduleRef.get(ChatAccessService);
    realtime = moduleRef.get(ChatRealtimeService);
    sessions = moduleRef.get(SessionService);
    applications = moduleRef.get(ApplicationService);
    storage = moduleRef.get(FileStorageService);
    resource = moduleRef.get(ResourceAccessService);
    chatService = moduleRef.get(ChatService);
    await purgeAll();
    for (const name of [
      'owner',
      'manager',
      'co',
      'co2',
      'v1',
      'v2',
      'v3',
      'admin',
    ] as const) {
      const role = name === 'admin' ? user_role.admin : user_role.volunteer;
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
          refreshToken: 'session',
          email_verified_at: new Date(),
          profil: {
            create: {
              first_name: name,
              last_name: 'Secret',
              phone_number: '0600000000',
            },
          },
        },
      });
      users[name] = { userId: u.id, role, emailVerified: true };
    }
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgA = (
      await prisma.organization.create({
        data: {
          name: `Asso 7h ${SUFFIX}`,
          description: 'Association de test 7h',
          user_id: users.owner.userId,
          address_id: addressId,
        },
      })
    ).id;
    await prisma.organization_manager.create({
      data: { organization_id: orgA, user_id: users.manager.userId },
    });
  });

  afterAll(async () => {
    await purgeAll();
    await prisma.$disconnect();
  });

  it('retrait motivé, hiérarchie, preuve isolée, notification et e-mail sans contenu', async () => {
    const e = await makeEvent();
    const bad = await say(e, users.v1, 'Message insultant');
    const lead = await say(e, users.owner, 'Consigne du principal');
    const coMsg = await say(e, users.co, 'Consigne du co-organisateur');

    // Vue du lecteur : retrait proposé selon la hiérarchie
    const seen = await messages.list(e.roomId, users.co, {});
    const flag = (id: number) =>
      seen.items.find((m) => m.id === id)?.moderatable;
    expect(flag(bad.id)).toBe(true);
    expect(flag(lead.id)).toBe(false);
    expect(flag(coMsg.id)).toBe(false);

    expect(
      codeOf(await fail(moderation.removeMessage(lead.id, users.co, 'Abus'))),
    ).toBe('MODERATION_HIERARCHY');
    expect(
      codeOf(
        await fail(moderation.removeMessage(lead.id, users.manager, 'Abus')),
      ),
    ).toBe('MODERATION_HIERARCHY');
    expect(
      codeOf(await fail(moderation.removeMessage(bad.id, users.v2, 'Abus'))),
    ).toBe('MODERATION_FORBIDDEN');
    expect(
      codeOf(await fail(moderation.removeMessage(bad.id, users.co, ' a '))),
    ).toBe('REASON_REQUIRED');

    const removed = await moderation.removeMessage(
      bad.id,
      users.co,
      'Propos insultants',
    );
    expect(removed.messageId).toBe(bad.id);
    const row = await prisma.chat_message.findUniqueOrThrow({
      where: { id: bad.id },
    });
    expect(row.body).toBeNull();
    expect(row.removed_by_id).toBe(users.co.userId);
    const evidence = await prisma.chat_evidence.findFirstOrThrow({
      where: { moderation_id: removed.moderationId },
    });
    expect(evidence.body).toBe('Message insultant');
    const [n] = await notes(users.v1, 'chat_content_removed');
    expect(n.link).toBe(`/moderation?decision=${removed.moderationId}`);
    expect(n.body).not.toContain('insult');
    expect(n.email).not.toBeNull();
    // Le principal peut retirer le message d'un co-organisateur ; deux retraits = un seul effet
    await moderation.removeMessage(coMsg.id, users.owner, 'Hors sujet');
    expect(
      codeOf(
        await fail(moderation.removeMessage(coMsg.id, users.owner, 'Encore')),
      ),
    ).toBe('CONTENT_GONE');
    const log = await moderation.log(e.roomId, users.manager);
    expect(log.items.map((i) => i.kind)).toEqual([
      'message_removed',
      'message_removed',
    ]);
    expect(codeOf(await fail(moderation.log(e.roomId, users.v2)))).toBe(
      'MODERATION_FORBIDDEN',
    );
  });

  it('avertissement privé : hiérarchie, notification, consultable par la seule personne visée', async () => {
    const e = await makeEvent();
    const w = await moderation.warn(e.roomId, users.co, {
      userId: users.v2.userId,
      reason: 'Retards répétés',
    });
    expect(w.kind).toBe('warning');
    expect(
      codeOf(
        await fail(
          moderation.warn(e.roomId, users.co, {
            userId: users.owner.userId,
            reason: 'Abus',
          }),
        ),
      ),
    ).toBe('MODERATION_HIERARCHY');
    expect(
      codeOf(
        await fail(
          moderation.warn(e.roomId, users.v1, {
            userId: users.v2.userId,
            reason: 'Abus',
          }),
        ),
      ),
    ).toBe('MODERATION_FORBIDDEN');
    const mine = await moderation.mine(users.v2);
    expect(mine.items[0]).toMatchObject({
      kind: 'warning',
      reason: 'Retards répétés',
      actorRole: 'co_organizer',
      contestable: true,
    });
    expect(
      (await moderation.mine(users.v3)).items.filter(
        (i) => i.event.id === e.id,
      ),
    ).toHaveLength(0);
    const [n] = await notes(users.v2, 'chat_warning');
    expect(n.email).not.toBeNull();
  });

  it('exclusion par le principal : places libérées, historique conservé, accès et recandidature bloqués', async () => {
    const e = await makeEvent();
    // Mission terminée (présence à pointer) + candidature en attente sur un autre créneau
    await assign(e, users.v1, e.pastSlotId);
    const otherSlot = await prisma.task_slot.create({
      data: {
        task_id: e.taskId,
        start: ago(-10 * H),
        end: ago(-12 * H),
        capacity: 2,
      },
    });
    await prisma.user_apply_task.create({
      data: {
        task_id: e.taskId,
        slot_id: otherSlot.id,
        active_slot_id: otherSlot.id,
        user_id: users.v1.userId,
        state: 'in_progress',
        slot_task: [],
      },
    });
    const sockets = fakeSockets(e.roomId, [users.v1, users.v2]);

    expect(
      codeOf(
        await fail(
          moderation.exclude(e.id, users.co, {
            userId: users.v1.userId,
            reason: 'Comportement',
          }),
        ),
      ),
    ).toBe('EXCLUSION_FORBIDDEN');
    expect(
      codeOf(
        await fail(
          moderation.exclude(e.id, users.owner, {
            userId: users.co.userId,
            reason: 'Comportement',
          }),
        ),
      ),
    ).toBe('MODERATION_HIERARCHY');

    const karmaBefore = await prisma.karma_entry.count({
      where: { account: { user_id: users.v1.userId } },
    });
    const results = await Promise.allSettled([
      moderation.exclude(e.id, users.owner, {
        userId: users.v1.userId,
        reason: 'Comportement agressif',
      }),
      moderation.exclude(e.id, users.owner, {
        userId: users.v1.userId,
        reason: 'Comportement agressif',
      }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(1);
    const ko = results.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(codeOf(ko.reason)).toBe('ALREADY_EXCLUDED');
    expect(
      (ok[0] as PromiseFulfilledResult<{ cancelledAssignments: number }>).value
        .cancelledAssignments,
    ).toBe(1);

    const rows = await prisma.task_assign.findMany({
      where: { user_id: users.v1.userId, task_id: e.taskId },
    });
    expect(rows.find((r) => r.slot_id === e.slotId)?.status).toBe('cancelled');
    expect(rows.find((r) => r.slot_id === e.slotId)?.active_slot_id).toBeNull();
    expect(rows.find((r) => r.slot_id === e.pastSlotId)?.status).toBe('active');
    const app = await prisma.user_apply_task.findFirstOrThrow({
      where: { user_id: users.v1.userId, slot_id: otherSlot.id },
    });
    expect(app.state).toBe('cancelled');
    expect(
      await prisma.karma_entry.count({
        where: { account: { user_id: users.v1.userId } },
      }),
    ).toBe(karmaBefore);

    // Révocation immédiate : REST, socket, liste des membres
    expect(codeOf(await fail(access.forRoom(e.roomId, users.v1.userId)))).toBe(
      'CHAT_ROOM_NOT_FOUND',
    );
    expect(sockets[0].emitted.some((x) => x.event === 'room:revoked')).toBe(
      true,
    );
    expect((await access.roomMembers(e.id))!.roles.has(users.v1.userId)).toBe(
      false,
    );
    // Recandidature refusée ; notification + e-mail
    expect(
      codeOf(await fail(applications.apply(otherSlot.id, {}, users.v1))),
    ).toBe('EVENT_EXCLUDED');
    const [n] = await notes(users.v1, 'chat_exclusion');
    expect(n.email).not.toBeNull();
    const ex = await moderation.exclusions(e.id, users.co);
    expect(ex[0]).toMatchObject({ active: true, cancelledAssignments: 1 });
  });

  it('exclusion (C3.2) : reconfirmations des affectations ET des candidatures annulées, rien pour les autres', async () => {
    const e = await makeEvent();
    const other = await makeEvent();
    const laterSlot = await prisma.task_slot.create({
      data: {
        task_id: e.taskId,
        start: ago(-10 * H),
        end: ago(-12 * H),
        capacity: 2,
      },
    });
    const change = (eventId: number, slotId: number) =>
      prisma.schedule_change.create({
        data: {
          event_id: eventId,
          slot_id: slotId,
          scope: 'slot',
          old_start: ago(-10 * H),
          old_end: ago(-12 * H),
          new_start: ago(-11 * H),
          new_end: ago(-13 * H),
          requires_reconfirmation: true,
          user_id: users.owner.userId,
        },
        select: { id: true },
      });
    const apply = (taskId: number, slotId: number, user: AuthUser) =>
      prisma.user_apply_task.create({
        data: {
          task_id: taskId,
          slot_id: slotId,
          active_slot_id: slotId,
          user_id: user.userId,
          state: 'in_progress',
          slot_task: [],
        },
        select: { id: true },
      });
    const reconfirm = (
      changeId: number,
      slotId: number,
      user: AuthUser,
      link: { assignment_id: number } | { application_id: number },
    ) =>
      prisma.assignment_reconfirmation.create({
        data: {
          change_id: changeId,
          slot_id: slotId,
          user_id: user.userId,
          ...link,
          previous_start: ago(-10 * H),
          previous_end: ago(-12 * H),
          proposed_start: ago(-11 * H),
          proposed_end: ago(-13 * H),
          respond_before: ago(-9 * H),
        },
        select: { id: true },
      });
    const assignmentOf = (ev: Ev, user: AuthUser) =>
      prisma.task_assign.findFirstOrThrow({
        where: { task_id: ev.taskId, slot_id: ev.slotId, user_id: user.userId },
        select: { id: true },
      });

    const ch = await change(e.id, laterSlot.id);
    const chOther = await change(other.id, other.slotId);
    // Bénévole exclu : reconfirmation liée à son affectation et à sa candidature
    const v1App = await apply(e.taskId, laterSlot.id, users.v1);
    const v1ByAssignment = await reconfirm(ch.id, e.slotId, users.v1, {
      assignment_id: (await assignmentOf(e, users.v1)).id,
    });
    const v1ByApplication = await reconfirm(ch.id, laterSlot.id, users.v1, {
      application_id: v1App.id,
    });
    // Autre bénévole du même événement, et même bénévole sur un autre événement
    const v2App = await apply(e.taskId, laterSlot.id, users.v2);
    const v2ByAssignment = await reconfirm(ch.id, e.slotId, users.v2, {
      assignment_id: (await assignmentOf(e, users.v2)).id,
    });
    const v2ByApplication = await reconfirm(ch.id, laterSlot.id, users.v2, {
      application_id: v2App.id,
    });
    const v1Elsewhere = await reconfirm(chOther.id, other.slotId, users.v1, {
      assignment_id: (await assignmentOf(other, users.v1)).id,
    });

    await moderation.exclude(e.id, users.owner, {
      userId: users.v1.userId,
      reason: 'Comportement agressif',
    });

    const statusOf = async (id: number) =>
      (
        await prisma.assignment_reconfirmation.findUniqueOrThrow({
          where: { id },
          select: { status: true },
        })
      ).status;
    expect(await statusOf(v1ByAssignment.id)).toBe('cancelled');
    expect(await statusOf(v1ByApplication.id)).toBe('cancelled');
    for (const id of [v2ByAssignment.id, v2ByApplication.id, v1Elsewhere.id])
      expect(await statusOf(id)).toBe('pending');
    // Historique conservé : lignes gardées, motif renseigné
    expect(
      await prisma.assignment_reconfirmation.findUniqueOrThrow({
        where: { id: v1ByApplication.id },
        select: { response_note: true },
      }),
    ).toEqual({ response_note: 'Exclusion de l’événement par l’organisateur' });
    expect(
      (
        await prisma.user_apply_task.findUniqueOrThrow({
          where: { id: v1App.id },
        })
      ).state,
    ).toBe('cancelled');
    // Engagements des autres intacts
    expect(
      (
        await prisma.user_apply_task.findUniqueOrThrow({
          where: { id: v2App.id },
        })
      ).state,
    ).toBe('in_progress');
    const untouched = await prisma.task_assign.findMany({
      where: {
        OR: [
          { task_id: e.taskId, user_id: { not: users.v1.userId } },
          { task_id: other.taskId },
        ],
      },
      select: { status: true },
    });
    expect(untouched.length).toBeGreaterThan(0);
    expect(untouched.every((a) => a.status === 'active')).toBe(true);
  });

  it('signalements : circuit, confidentialité du déclarant, doublon, décision d’équipe, transmission', async () => {
    const e = await makeEvent();
    const m = await say(e, users.v1, 'Spam publicitaire');
    const coMsg = await say(e, users.co, 'Message du co-organisateur');

    const r1 = await reports.create(users.v2, {
      roomId: e.roomId,
      targetType: 'message',
      messageId: m.id,
      reason: 'spam',
    });
    expect(r1.route).toBe('team');
    expect(
      codeOf(
        await fail(
          reports.create(users.v2, {
            roomId: e.roomId,
            targetType: 'message',
            messageId: m.id,
            reason: 'spam',
          }),
        ),
      ),
    ).toBe('REPORT_EXISTS');
    expect(
      codeOf(
        await fail(
          reports.create(users.v1, {
            roomId: e.roomId,
            targetType: 'message',
            messageId: m.id,
            reason: 'spam',
          }),
        ),
      ),
    ).toBe('SELF_REPORT');
    expect((await notes(users.co, 'chat_report_received')).length).toBe(1);

    // Équipe visée, gravité, demande directe : administration
    expect(
      (
        await reports.create(users.v2, {
          roomId: e.roomId,
          targetType: 'message',
          messageId: coMsg.id,
          reason: 'other',
        })
      ).route,
    ).toBe('admin');
    expect(
      (
        await reports.create(users.v3, {
          roomId: e.roomId,
          targetType: 'behavior',
          userId: users.v1.userId,
          reason: 'threat',
        })
      ).route,
    ).toBe('admin');

    // Équipe : jamais l'identité du déclarant, preuve figée
    const list = await reports.teamList(e.roomId, users.co);
    expect(list.openCount).toBe(1);
    expect(JSON.stringify(list)).not.toContain(`"userId":${users.v2.userId}`);
    expect(list.items[0].target.message?.body).toBe('Spam publicitaire');
    expect(codeOf(await fail(reports.teamList(e.roomId, users.v1)))).toBe(
      'MODERATION_FORBIDDEN',
    );

    // Transmission par le déclarant : pas avant 72 h
    expect(codeOf(await fail(reports.escalate(r1.id, users.v2)))).toBe(
      'REPORT_NOT_ESCALABLE',
    );

    const decided = await reports.teamDecide(r1.id, users.co, {
      decision: 'upheld',
      note: 'Publicité retirée',
      remove: true,
    });
    expect(decided.status).toBe('upheld');
    expect(
      (await prisma.chat_message.findUniqueOrThrow({ where: { id: m.id } }))
        .removed_at,
    ).not.toBeNull();
    const evidence = await prisma.chat_evidence.findMany({
      where: { report_id: r1.id },
    });
    expect(evidence.every((x) => x.release_after !== null)).toBe(true);
    const mine = await reports.mine(users.v2);
    expect(mine.items.find((x) => x.id === r1.id)).toMatchObject({
      status: 'upheld',
      decisionNote: 'Publicité retirée',
    });
    expect((await notes(users.v2, 'chat_report_decision')).length).toBe(1);

    // Déclarant membre de l'équipe : ne statue pas sur son propre signalement ; après 72 h,
    // un dossier non traité est transmissible par le déclarant
    const m2 = await say(e, users.v3, 'Hors sujet');
    const r2 = await reports.create(users.co, {
      roomId: e.roomId,
      targetType: 'message',
      messageId: m2.id,
      reason: 'inappropriate',
    });
    expect(
      codeOf(
        await fail(
          reports.teamDecide(r2.id, users.co, {
            decision: 'rejected',
            note: 'Rien',
          }),
        ),
      ),
    ).toBe('SELF_DECISION');
    await prisma.chat_report.update({
      where: { id: r2.id },
      data: { created_at: ago(73 * H) },
    });
    const escalated = await reports.escalate(r2.id, users.co);
    expect(escalated).toMatchObject({ route: 'admin' });
    expect(
      (await reportAdmin.adminList('open')).items.some(
        (x) => x.id === r2.id && x.routeReason === 'unresolved',
      ),
    ).toBe(true);
  });

  it('contestation : dossier admin journalisé, levée d’exclusion sans réattribution, restauration', async () => {
    const e = await makeEvent();
    const ex = await moderation.exclude(e.id, users.owner, {
      userId: users.v3.userId,
      reason: 'Exclusion abusive',
    });
    const decision = (await moderation.mine(users.v3)).items.find(
      (i) => i.kind === 'exclusion' && i.event.id === e.id,
    )!;
    // Contestation possible sans accès au salon
    const contest = await reports.create(users.v3, {
      roomId: 0,
      targetType: 'moderation',
      moderationId: decision.id,
      reason: 'abuse_of_power',
      details: 'Aucune raison',
    });
    expect(contest.route).toBe('admin');
    expect(
      (await moderation.mine(users.v3)).items.find((i) => i.id === decision.id)
        ?.contestReportId,
    ).toBe(contest.id);

    const view = await reportAdmin.adminDetail(contest.id, users.admin);
    expect(view.reporter?.userId).toBe(users.v3.userId);
    expect(view.actions).toMatchObject({ liftExclusion: true, suspend: true });
    expect(
      await prisma.admin_action_log.count({
        where: {
          entity: 'chat_report',
          entity_key: String(contest.id),
          action: 'view',
        },
      }),
    ).toBe(1);

    await reportAdmin.adminDecide(contest.id, users.admin, {
      decision: 'upheld',
      note: 'Exclusion non justifiée',
      liftExclusion: true,
    });
    const x = await prisma.event_exclusion.findUniqueOrThrow({
      where: { id: ex.exclusion.id },
    });
    expect(x.active_user_id).toBeNull();
    // Aucune place rétablie automatiquement ; accès réel seulement après nouvelle affectation
    const a = await prisma.task_assign.findFirstOrThrow({
      where: { user_id: users.v3.userId, slot_id: e.slotId },
    });
    expect(a.status).toBe('cancelled');
    expect(codeOf(await fail(access.forRoom(e.roomId, users.v3.userId)))).toBe(
      'CHAT_ROOM_NOT_FOUND',
    );

    // Restauration d'un message retiré, après contestation
    const msg = await say(e, users.v2, 'Message légitime');
    const removal = await moderation.removeMessage(
      msg.id,
      users.co,
      'Erreur de jugement',
    );
    const c2 = await reports.create(users.v2, {
      roomId: 0,
      targetType: 'moderation',
      moderationId: removal.moderationId,
      reason: 'abuse_of_power',
    });
    const v2view = await reportAdmin.adminDetail(c2.id, users.admin);
    expect(v2view.actions.restore).toBe(true);
    expect(v2view.evidence[0].body).toBe('Message légitime');
    await reportAdmin.adminDecide(c2.id, users.admin, {
      decision: 'upheld',
      note: 'Retrait injustifié',
      restore: true,
      warn: true,
    });
    const restored = await prisma.chat_message.findUniqueOrThrow({
      where: { id: msg.id },
    });
    expect(restored.body).toBe('Message légitime');
    expect(restored.removed_at).toBeNull();
    expect((await notes(users.co, 'chat_warning')).length).toBeGreaterThan(0);
    expect(
      codeOf(
        await fail(
          reportAdmin.adminDecide(c2.id, users.admin, {
            decision: 'rejected',
            note: 'Doublon',
          }),
        ),
      ),
    ).toBe('REPORT_CLOSED');
  });

  it('suspension individuelle : sessions, accès, sockets ; levée', async () => {
    const e = await makeEvent();
    const m = await say(e, users.v2, 'Menaces');
    const r = await reports.create(users.v1, {
      roomId: e.roomId,
      targetType: 'message',
      messageId: m.id,
      reason: 'threat',
    });
    const sockets = fakeSockets(e.roomId, [users.v2, users.v1]);
    await reportAdmin.adminDecide(r.id, users.admin, {
      decision: 'upheld',
      note: 'Menaces graves',
      remove: true,
      suspend: true,
    });
    const u = await prisma.user.findUniqueOrThrow({
      where: { id: users.v2.userId },
    });
    expect(u.suspended_at).not.toBeNull();
    expect(u.refreshToken).toBeNull();
    expect(
      await sessions.isActive({
        userId: users.v2.userId,
        role: user_role.volunteer,
      }),
    ).toBeNull();
    expect(sockets[0].disconnected).toBe(true);
    expect(sockets[1].disconnected).toBe(false);
    expect(codeOf(await fail(access.forRoom(e.roomId, users.v2.userId)))).toBe(
      'CHAT_ROOM_NOT_FOUND',
    );
    expect((await reportAdmin.suspension(users.v2.userId)).suspended).toBe(
      true,
    );

    await reportAdmin.liftSuspension(
      users.v2.userId,
      users.admin,
      'Fin de la sanction',
    );
    expect((await reportAdmin.suspension(users.v2.userId)).suspended).toBe(
      false,
    );
    await prisma.user.update({
      where: { id: users.v2.userId },
      data: { refreshToken: 'session' },
    });
    expect(
      await sessions.isActive({
        userId: users.v2.userId,
        role: user_role.volunteer,
      }),
    ).not.toBeNull();
  });

  it('purge J+7 : contenus supprimés, preuves des dossiers conservées, données métier intactes, idempotente', async () => {
    const e = await makeEvent();
    const m = await say(e, users.v1, 'Contenu signalé');
    const m2 = await say(e, users.v2, 'Message ordinaire');
    await messages.react(m2.id, users.v1, { emoji: '👍', active: true });
    // Fichier disponible joint au message signalé
    const key = storage.newKey();
    await storage.write('files', key, Buffer.from('%PDF-1.4\n%%EOF\n'));
    await prisma.chat_attachment.create({
      data: {
        room_id: e.roomId,
        message_id: m.id,
        uploader_id: users.v1.userId,
        uploader_team: false,
        storage_key: key,
        original_name: 'preuve.pdf',
        extension: 'pdf',
        mime: 'application/pdf',
        kind: 'pdf',
        size_bytes: 15,
        status: 'available',
      },
    });
    const r = await reports.create(users.v3, {
      roomId: e.roomId,
      targetType: 'message',
      messageId: m.id,
      reason: 'inappropriate',
      toAdmin: true,
    });
    await moderation.warn(e.roomId, users.co, {
      userId: users.v2.userId,
      reason: 'Avertissement simple',
    });
    const fileEvidence = await prisma.chat_evidence.findFirstOrThrow({
      where: { report_id: r.id, attachment_id: { not: null } },
    });
    expect(await storage.exists('evidence', fileEvidence.storage_key!)).toBe(
      true,
    );
    const assignsBefore = await prisma.task_assign.count({
      where: { task_id: e.taskId },
    });

    // Avant l'échéance : rien
    expect(await purger.purgeRoom(e.roomId, e.id)).toBe(false);
    // Événement clos depuis 8 jours : salon expiré, accès bloqué AVANT même la purge
    await prisma.event.update({
      where: { id: e.id },
      data: {
        status: event_status.end,
        end: ago(8 * D),
        closed_at: ago(8 * D),
      },
    });
    await prisma.task_slot.updateMany({
      where: { task_id: e.taskId },
      data: { start: ago(8 * D + H), end: ago(8 * D) },
    });
    expect(
      (await access.forRoom(e.roomId, users.owner.userId)).access.permissions
        .read,
    ).toBe(false);

    await purger.purgeExpiredRooms();
    expect(
      await prisma.chat_message.count({ where: { room_id: e.roomId } }),
    ).toBe(0);
    expect(
      await prisma.chat_reaction.count({ where: { message_id: m2.id } }),
    ).toBe(0);
    expect(
      await prisma.chat_attachment.count({ where: { room_id: e.roomId } }),
    ).toBe(0);
    expect(await storage.exists('files', key)).toBe(false);
    expect(
      await prisma.chat_member_state.count({ where: { room_id: e.roomId } }),
    ).toBe(0);
    expect(
      await prisma.notification.count({
        where: {
          event_id: e.id,
          kind: { in: ['chat_messages', 'chat_mention', 'chat_warning'] },
        },
      }),
    ).toBe(0);
    expect(
      await prisma.chat_moderation.count({
        where: { event_id: e.id, kind: 'warning' },
      }),
    ).toBe(0);
    // Dossier ouvert : preuves conservées malgré la purge
    expect(await prisma.chat_report.count({ where: { id: r.id } })).toBe(1);
    expect(
      (
        await prisma.chat_evidence.findFirstOrThrow({
          where: { report_id: r.id, attachment_id: null },
        })
      ).body,
    ).toBe('Contenu signalé');
    expect(await storage.exists('evidence', fileEvidence.storage_key!)).toBe(
      true,
    );
    // Données métier intactes
    expect(
      await prisma.task_assign.count({ where: { task_id: e.taskId } }),
    ).toBe(assignsBefore);
    expect(await prisma.event.count({ where: { id: e.id } })).toBe(1);
    // Idempotente
    expect(await purger.purgeRoom(e.roomId, e.id)).toBe(true);
    await purger.run();

    // Résolution puis échéance des 3 mois : dossier et preuves supprimés
    const view = await reportAdmin.adminDetail(r.id, users.admin);
    expect(view.actions.remove).toBe(false);
    await reportAdmin.adminDecide(r.id, users.admin, {
      decision: 'upheld',
      note: 'Constaté',
    });
    await prisma.chat_report.update({
      where: { id: r.id },
      data: { purge_after: ago(H) },
    });
    await prisma.chat_evidence.updateMany({
      where: { report_id: r.id },
      data: { release_after: ago(H) },
    });
    await purger.run();
    expect(await prisma.chat_report.count({ where: { id: r.id } })).toBe(0);
    expect(
      await prisma.chat_evidence.count({ where: { report_id: r.id } }),
    ).toBe(0);
    expect(await storage.exists('evidence', fileEvidence.storage_key!)).toBe(
      false,
    );
  });

  it('principal délégué hors association : exclusion et modération limitées à l’événement', async () => {
    const e = await makeEvent();
    // Transfert accepté par un non-membre (co-organisateur) : principal délégué
    await prisma.event_co_organizer.updateMany({
      where: { event_id: e.id },
      data: { active_user_id: null, removed_at: new Date() },
    });
    await prisma.event.update({
      where: { id: e.id },
      data: {
        principal_organizer_id: users.co.userId,
        principal_delegated: true,
      },
    });
    const ownerMsg = await say(e, users.owner, 'Message du propriétaire');
    const vMsg = await say(e, users.v2, 'Message bénévole');
    expect(
      codeOf(
        await fail(
          moderation.exclude(e.id, users.owner, {
            userId: users.v3.userId,
            reason: 'Essai',
          }),
        ),
      ),
    ).toBe('EXCLUSION_FORBIDDEN');
    // Rang égal principal / gestionnaires : aucune modération croisée
    expect(
      codeOf(
        await fail(moderation.removeMessage(ownerMsg.id, users.co, 'Essai')),
      ),
    ).toBe('MODERATION_HIERARCHY');
    await moderation.removeMessage(vMsg.id, users.co, 'Hors sujet');
    const ex = await moderation.exclude(e.id, users.co, {
      userId: users.v3.userId,
      reason: 'Comportement',
    });
    expect(ex.exclusion.active).toBe(true);
    // Aucun droit global : ni édition de l'événement, ni espace organisateur de l'association
    const role = await resource.eventRole(e.id, users.co.userId);
    expect(role!.capabilities.has('exclusion')).toBe(true);
    expect(role!.capabilities.has('edit')).toBe(false);
    expect(await resource.isOrganizer(users.co.userId)).toBe(false);
  });

  it('co-organisateurs protégés entre eux ; signalements graves et équipe routés vers l’administration', async () => {
    const e = await makeEvent();
    await assign(e, users.co2, e.slotId);
    await prisma.event_co_organizer.create({
      data: {
        event_id: e.id,
        user_id: users.co2.userId,
        active_user_id: users.co2.userId,
        designated_by_id: users.owner.userId,
      },
    });
    const co2Msg = await say(e, users.co2, 'Consigne co2');
    expect(
      codeOf(await fail(moderation.removeMessage(co2Msg.id, users.co, 'Abus'))),
    ).toBe('MODERATION_HIERARCHY');
    expect(
      codeOf(
        await fail(
          moderation.warn(e.roomId, users.co, {
            userId: users.co2.userId,
            reason: 'Abus',
          }),
        ),
      ),
    ).toBe('MODERATION_HIERARCHY');
    expect(
      codeOf(
        await fail(
          moderation.exclude(e.id, users.co, {
            userId: users.co2.userId,
            reason: 'Abus',
          }),
        ),
      ),
    ).toBe('EXCLUSION_FORBIDDEN');
    expect(
      codeOf(
        await fail(
          moderation.exclude(e.id, users.owner, {
            userId: users.co2.userId,
            reason: 'Abus',
          }),
        ),
      ),
    ).toBe('MODERATION_HIERARCHY');
    const seen = await messages.list(e.roomId, users.co, {});
    expect(seen.items.find((m) => m.id === co2Msg.id)?.moderatable).toBe(false);
    const parts = (await chatService.participants(e.roomId, users.co))
      .participants;
    expect(
      parts.find((p) => p.userId === users.co2.userId)?.moderation,
    ).toEqual({ warn: false, exclude: false });

    const vMsg = await say(e, users.v1, 'Texte');
    const route = async (input: Record<string, unknown>) =>
      (await reports.create(users.v2, { roomId: e.roomId, ...input })).route;
    // Graves (menace, discrimination) et personnes de l'équipe : administration
    expect(
      await route({
        targetType: 'message',
        messageId: vMsg.id,
        reason: 'threat',
      }),
    ).toBe('admin');
    expect(
      await route({
        targetType: 'behavior',
        userId: users.v1.userId,
        reason: 'discrimination',
      }),
    ).toBe('admin');
    expect(
      await route({
        targetType: 'message',
        messageId: co2Msg.id,
        reason: 'harassment',
      }),
    ).toBe('admin');
    expect(
      await route({
        targetType: 'behavior',
        userId: users.owner.userId,
        reason: 'abuse_of_power',
      }),
    ).toBe('admin');
    expect(
      await route({
        targetType: 'behavior',
        userId: users.manager.userId,
        reason: 'spam',
        toAdmin: false,
      }),
    ).toBe('admin');
    // Incident ordinaire visant un bénévole : équipe
    expect(
      await route({
        targetType: 'behavior',
        userId: users.v3.userId,
        reason: 'spam',
      }),
    ).toBe('team');
  });

  it('purge : recours, preuves et décisions administratives conservés ; seules les données de chat expirées supprimées', async () => {
    const e = await makeEvent();
    // Retrait d'équipe contesté (recours ouvert) + exclusion contestée puis décidée par l'admin
    const msg = await say(e, users.v2, 'Message retiré puis contesté');
    const removal = await moderation.removeMessage(
      msg.id,
      users.co,
      'Hors sujet',
    );
    const contest = await reports.create(users.v2, {
      roomId: 0,
      targetType: 'moderation',
      moderationId: removal.moderationId,
      reason: 'abuse_of_power',
    });
    const ex = await moderation.exclude(e.id, users.owner, {
      userId: users.v3.userId,
      reason: 'Comportement',
    });
    const exDecision = (await moderation.mine(users.v3)).items.find(
      (i) => i.kind === 'exclusion' && i.event.id === e.id,
    )!;
    const exContest = await reports.create(users.v3, {
      roomId: 0,
      targetType: 'moderation',
      moderationId: exDecision.id,
      reason: 'abuse_of_power',
    });
    await reportAdmin.adminDetail(exContest.id, users.admin);
    await reportAdmin.adminDecide(exContest.id, users.admin, {
      decision: 'rejected',
      note: 'Exclusion justifiée',
    });
    // Avertissement sans dossier : purgé avec le salon
    const warning = await moderation.warn(e.roomId, users.co, {
      userId: users.v1.userId,
      reason: 'Simple rappel',
    });

    const past = ago(8 * D);
    await prisma.event.update({
      where: { id: e.id },
      data: { status: event_status.end, end: past, closed_at: past },
    });
    await prisma.task_slot.updateMany({
      where: { task_id: e.taskId },
      data: { start: ago(8 * D + H), end: past },
    });
    await purger.run();

    // Données de chat expirées supprimées
    expect(
      await prisma.chat_message.count({ where: { room_id: e.roomId } }),
    ).toBe(0);
    expect(
      await prisma.chat_moderation.count({ where: { id: warning.id } }),
    ).toBe(0);
    // Recours ouvert : dossier, décision contestée et preuve du texte retiré conservés
    expect(
      await prisma.chat_report.count({
        where: { id: contest.id, status: 'open' },
      }),
    ).toBe(1);
    expect(
      await prisma.chat_moderation.count({
        where: { id: removal.moderationId },
      }),
    ).toBe(1);
    const proof = await prisma.chat_evidence.findFirstOrThrow({
      where: { moderation_id: removal.moderationId },
    });
    expect(proof.body).toBe('Message retiré puis contesté');
    expect(proof.report_id).toBe(contest.id);
    // Dossier résolu : conservé 3 mois, décision et journal administratifs intacts
    const resolved = await prisma.chat_report.findUniqueOrThrow({
      where: { id: exContest.id },
    });
    expect(resolved.status).toBe('rejected');
    expect(resolved.purge_after!.getTime()).toBeGreaterThan(
      Date.now() + 80 * D,
    );
    expect(
      await prisma.admin_action_log.count({
        where: { entity: 'chat_report', entity_key: String(exContest.id) },
      }),
    ).toBe(2);
    // Exclusion : décision métier conservée
    expect(
      await prisma.event_exclusion.count({
        where: { id: ex.exclusion.id, active_user_id: users.v3.userId },
      }),
    ).toBe(1);
    expect(
      await prisma.chat_moderation.count({
        where: { exclusion_id: ex.exclusion.id },
      }),
    ).toBe(1);
    // Aperçu de l'admin toujours possible après purge du salon
    const view = await reportAdmin.adminDetail(contest.id, users.admin);
    expect(
      view.evidence.some((x) => x.body === 'Message retiré puis contesté'),
    ).toBe(true);
    expect(view.actions.restore).toBe(false);
  });

  it('anonymisation du déclarant : dossier conservé sans lien identifiant', async () => {
    const e = await makeEvent();
    const m = await say(e, users.v1, 'À signaler');
    const r = await reports.create(users.v3, {
      roomId: e.roomId,
      targetType: 'message',
      messageId: m.id,
      reason: 'spam',
    });
    await prisma.$transaction((tx) => anonymizeChatRoles(tx, users.v3.userId));
    const row = await prisma.chat_report.findUniqueOrThrow({
      where: { id: r.id },
    });
    expect(row.reporter_id).toBeNull();
    expect(row.open_key).toBeNull();
    expect(
      (await reports.teamList(e.roomId, users.co)).items.some(
        (x) => x.id === r.id,
      ),
    ).toBe(true);
  });
});
