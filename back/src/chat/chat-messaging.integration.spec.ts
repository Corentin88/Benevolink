/**
 * Lots 7b-7f — messages, droits, révocation temps réel, mentions, déduplication, épinglage
 * concurrent, annonces, non-lus, silencieux, échéances (avertissement J+7, récapitulatif),
 * revérification des e-mails, anonymisation. Base benevolink_test, vrais services et Prisma.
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
import { eventTeam } from 'src/notification/notify';
import { ChatAccessService } from './chat-access.service';
import { ChatService } from './chat.service';
import { ChatMessageService } from './chat-message.service';
import { ChatPresenceService } from './chat-presence.service';
import {
  ChatRealtimeService,
  type ChatSocketData,
} from './chat-realtime.service';
import { ChatLifecycleService } from './chat-lifecycle.service';
import { ChatPurgeService } from './chat-purge.service';
import { chatEmailSkip } from './chat-outbox-check';
import { anonymizeChatRoles } from './chat-anonymize';
import { CHAT_LIMITS } from './chat-message-rules';
import { FileStorageService } from 'src/antivirus/file-storage.service';

jest.setTimeout(60_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.7b.${SUFFIX}@test.fr`;
const H = 3_600_000;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);
const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;
const statusOf = (e: unknown) => (e as HttpException).getStatus();
const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('Échec attendu');
};
let seq = 0;
const cid = () => `test-${SUFFIX}-${++seq}`.slice(0, 36);

type Name = 'owner' | 'manager' | 'co' | 'v1' | 'v2' | 'v3' | 'outsider';

describe('Chat événementiel — messages et notifications (intégration)', () => {
  let prisma: PrismaService;
  let messages: ChatMessageService;
  let chat: ChatService;
  let realtime: ChatRealtimeService;
  let lifecycle: ChatLifecycleService;
  let orgA: number;
  let addressId: number;
  const users: Record<Name, AuthUser> = {} as never;

  const ids = () => Object.values(users).map((u) => u.userId);

  const purge = async () => {
    const userIds = (
      await prisma.user.findMany({
        where: { mail: { contains: '.7b.', endsWith: '@test.fr' } },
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
    await prisma.chat_member_state.deleteMany({
      where: { user_id: { in: userIds } },
    });
    await prisma.chat_preference.deleteMany({
      where: { user_id: { in: userIds } },
    });
    await prisma.notification.deleteMany({
      where: { user_id: { in: userIds } },
    });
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

  const makeEvent = async (status: event_status = event_status.published) => {
    const start = ago(1);
    const end = ago(-4);
    const event = await prisma.event.create({
      data: {
        name: 'Fête 7b',
        description: 'Test 7b',
        address_id: addressId,
        organization_id: orgA,
        status,
        start,
        end,
        principal_organizer_id: users.owner.userId,
        chat_room: { create: {} },
      },
      include: { chat_room: true },
    });
    const task = await prisma.task.create({
      data: {
        name: 'Accueil 7b',
        description: 'Mission',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 5,
        start,
        end,
        event_id: event.id,
        slot_task: [],
      },
    });
    const slot = await prisma.task_slot.create({
      data: { task_id: task.id, start, end, capacity: 5 },
    });
    const e = {
      id: event.id,
      roomId: event.chat_room!.id,
      taskId: task.id,
      slotId: slot.id,
    };
    for (const v of [users.v1, users.v2]) await assign(e, v);
    await prisma.event_co_organizer.create({
      data: {
        event_id: e.id,
        user_id: users.co.userId,
        active_user_id: users.co.userId,
        designated_by_id: users.owner.userId,
      },
    });
    await assign(e, users.co);
    return e;
  };

  const assign = (e: { taskId: number; slotId: number }, user: AuthUser) =>
    prisma.task_assign.create({
      data: {
        task_id: e.taskId,
        slot_id: e.slotId,
        user_id: user.userId,
        active_slot_id: e.slotId,
        status: assignment_status.active,
        slot_task: [],
      },
    });

  const cancelAssignment = (eventId: number, user: AuthUser) =>
    prisma.task_assign.updateMany({
      where: { user_id: user.userId, task: { event_id: eventId } },
      data: {
        status: assignment_status.cancelled,
        active_slot_id: null,
        cancelled_at: new Date(),
      },
    });

  const notes = (user: AuthUser, kind?: string) =>
    prisma.notification.findMany({
      where: {
        user_id: user.userId,
        ...(kind ? { kind: kind as never } : {}),
      },
      include: { email: true },
    });

  /** Faux sockets Socket.IO abonnés à un salon (diffusion filtrée par le serveur). */
  const fakeSockets = (roomId: number, list: AuthUser[]) => {
    const sockets = list.map((u, i) => {
      const emitted: { event: string; payload: unknown }[] = [];
      const s = {
        id: `s${i}`,
        data: {
          userId: u.userId,
          role: u.role,
          expiresAt: Date.now() + H,
          rooms: new Map([[roomId, 0]]),
        } as ChatSocketData,
        emitted,
        disconnected: false,
        emit(event: string, payload?: unknown) {
          emitted.push({ event, payload });
          return true;
        },
        leave: jest.fn(),
        disconnect() {
          this.disconnected = true;
        },
      };
      return s;
    });
    const server = {
      adapter: {
        rooms: new Map([[`room:${roomId}`, new Set(sockets.map((s) => s.id))]]),
      },
      sockets: new Map(sockets.map((s) => [s.id, s as unknown as Socket])),
      to: () => ({ emit: () => true }),
    };
    realtime.attach(server as never);
    return sockets;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ResourceAccessService,
        ChatAccessService,
        ChatService,
        ChatPresenceService,
        ChatRealtimeService,
        ChatMessageService,
        ChatLifecycleService,
        ChatPurgeService,
        FileStorageService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    messages = moduleRef.get(ChatMessageService);
    chat = moduleRef.get(ChatService);
    realtime = moduleRef.get(ChatRealtimeService);
    lifecycle = moduleRef.get(ChatLifecycleService);
    await purge();
    for (const name of [
      'owner',
      'manager',
      'co',
      'v1',
      'v2',
      'v3',
      'outsider',
    ] as const) {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role: user_role.volunteer,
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
      users[name] = {
        userId: u.id,
        role: user_role.volunteer,
        emailVerified: true,
      };
    }
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgA = (
      await prisma.organization.create({
        data: {
          name: `Asso 7b ${SUFFIX}`,
          description: 'Association de test 7b',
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
    await purge();
    await prisma.$disconnect();
  });

  it('envoi, historique paginé, renvoi dédoublonné et accès refusé aux tiers', async () => {
    const e = await makeEvent();
    const clientId = cid();
    const [a, b] = await Promise.all([
      messages.send(e.roomId, users.v1, {
        clientId,
        body: '  Bonjour <b>tous</b>  ',
      }),
      messages.send(e.roomId, users.v1, {
        clientId,
        body: '  Bonjour <b>tous</b>  ',
      }),
    ]);
    expect(a.id).toBe(b.id);
    expect(a.body).toBe('Bonjour <b>tous</b>');
    expect(a.authorRole).toBe('volunteer');
    expect(
      await prisma.chat_message.count({ where: { room_id: e.roomId } }),
    ).toBe(1);
    for (let i = 0; i < 4; i++)
      await messages.send(e.roomId, users.v2, {
        clientId: cid(),
        body: `m${i}`,
      });
    const page = await messages.list(e.roomId, users.v1, { limit: 3 });
    expect(page.items.map((m) => m.body)).toEqual(['m1', 'm2', 'm3']);
    expect(page.hasMoreBefore).toBe(true);
    const older = await messages.list(e.roomId, users.v1, {
      before: page.items[0].id,
      limit: 10,
    });
    expect(older.items.map((m) => m.body)).toEqual([
      'Bonjour <b>tous</b>',
      'm0',
    ]);
    // Rattrapage après coupure
    const after = await messages.list(e.roomId, users.v1, { after: a.id });
    expect(after.items).toHaveLength(4);

    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v3, { clientId: cid(), body: 'x' }),
        ),
      ),
    ).toBe('CHAT_ROOM_NOT_FOUND');
    expect(
      codeOf(await fail(messages.list(e.roomId, users.outsider, {}))),
    ).toBe('CHAT_ROOM_NOT_FOUND');
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v1, {
            clientId: cid(),
            body: 'x'.repeat(CHAT_LIMITS.bodyMax + 1),
          }),
        ),
      ),
    ).toBe('CHAT_BODY_TOO_LONG');
    // Rôle figé à l'envoi : le co-organisateur retiré garde son ancien rôle sur ses messages
    const coMsg = await messages.send(e.roomId, users.co, {
      clientId: cid(),
      body: 'coord',
    });
    expect(coMsg.authorRole).toBe('co_organizer');
    await prisma.event_co_organizer.updateMany({
      where: { event_id: e.id },
      data: { active_user_id: null, removed_at: new Date() },
    });
    const again = await messages.byIds(e.roomId, users.v1, [coMsg.id]);
    expect(again.items[0].authorRole).toBe('co_organizer');
    const list = await chat.participants(e.roomId, users.v1);
    expect(
      list.participants.find((p) => p.userId === users.co.userId)?.role,
    ).toBe('volunteer');
    // Identité minimale, karma nombre seul, jamais de nom complet
    expect(JSON.stringify(list)).not.toContain('Secret');
  });

  it('modification 30 min par l’auteur, suppression = contenu et épinglage invalidés', async () => {
    const e = await makeEvent();
    const m = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'avant',
    });
    expect(
      codeOf(await fail(messages.edit(m.id, users.v2, { body: 'pirate' }))),
    ).toBe('CHAT_EDIT_FORBIDDEN');
    const edited = await messages.edit(m.id, users.v1, { body: 'après' });
    expect(edited.body).toBe('après');
    expect(edited.editedAt).not.toBeNull();
    expect(
      await prisma.chat_message_revision.count({ where: { message_id: m.id } }),
    ).toBe(1);
    await prisma.chat_message.update({
      where: { id: m.id },
      data: { created_at: new Date(Date.now() - 31 * 60_000) },
    });
    expect(
      codeOf(await fail(messages.edit(m.id, users.v1, { body: 'trop tard' }))),
    ).toBe('CHAT_EDIT_FORBIDDEN');

    await messages.pin(m.id, users.owner);
    const removed = await messages.remove(m.id, users.v1);
    expect(removed.status).toBe('deleted');
    expect(removed.body).toBeNull();
    expect(removed.pinned).toBe(false);
    expect((await messages.pins(e.roomId, users.v1)).items).toHaveLength(0);
    expect(
      (await messages.search(e.roomId, users.v1, { q: 'après' })).items,
    ).toHaveLength(0);
    // Réponse à un message supprimé refusée
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v2, {
            clientId: cid(),
            body: 'r',
            replyToId: m.id,
          }),
        ),
      ),
    ).toBe('CHAT_REPLY_UNAVAILABLE');
    // Lecture seule (annulation) : ni envoi, ni réaction, ni suppression
    const n = await messages.send(e.roomId, users.v2, {
      clientId: cid(),
      body: 'reste',
    });
    await prisma.event.update({
      where: { id: e.id },
      data: { status: event_status.cancelled, cancelled_at: new Date() },
    });
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v2, { clientId: cid(), body: 'x' }),
        ),
      ),
    ).toBe('CHAT_READ_ONLY');
    expect(
      codeOf(
        await fail(
          messages.react(n.id, users.v1, { emoji: '👍', active: true }),
        ),
      ),
    ).toBe('CHAT_READ_ONLY');
    expect(codeOf(await fail(messages.remove(n.id, users.v2)))).toBe(
      'CHAT_DELETE_FORBIDDEN',
    );
  });

  it('réactions limitées à la liste, sans notification', async () => {
    const e = await makeEvent();
    const m = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'r',
    });
    expect(
      codeOf(
        await fail(
          messages.react(m.id, users.v2, { emoji: '💩', active: true }),
        ),
      ),
    ).toBe('CHAT_REACTION_INVALID');
    const before = (await notes(users.v1)).length;
    await messages.react(m.id, users.v2, { emoji: '🎉', active: true });
    const r = await messages.react(m.id, users.v2, {
      emoji: '🎉',
      active: true,
    });
    expect(r.reactions).toEqual([
      { emoji: '🎉', count: 1, userIds: [users.v2.userId] },
    ]);
    expect((await notes(users.v1)).length).toBe(before);
    expect(
      (await messages.react(m.id, users.v2, { emoji: '🎉', active: false }))
        .reactions,
    ).toEqual([]);
  });

  it('mentions structurées : droits, destinataires actifs, déduplication, édition, e-mails', async () => {
    const e = await makeEvent();
    // Bénévole : ni @Tous ni @mission ; mention d'un tiers refusée
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v1, {
            clientId: cid(),
            body: '@Tous',
            mentions: { all: true },
          }),
        ),
      ),
    ).toBe('CHAT_MENTION_FORBIDDEN');
    expect(
      codeOf(
        await fail(
          messages.send(e.roomId, users.v1, {
            clientId: cid(),
            body: '@outsider',
            mentions: { users: [users.outsider.userId] },
          }),
        ),
      ),
    ).toBe('CHAT_MENTION_INVALID');
    // @mission par l'équipe : affectés ACTIFS seulement, e-mail systématique
    await cancelAssignment(e.id, users.v2);
    const m = await messages.send(e.roomId, users.owner, {
      clientId: cid(),
      body: '@Accueil merci',
      mentions: { tasks: [e.taskId], users: [users.v1.userId] },
    });
    const v1 = await notes(users.v1, 'chat_mention');
    expect(v1).toHaveLength(1);
    expect(v1[0].email).not.toBeNull();
    expect(await notes(users.v2, 'chat_mention')).toHaveLength(0);
    // Pas de notification « nouveaux messages » en plus de la mention pour ce message.
    // Filtre par événement : `created_at` est à la seconde, une comparaison temporelle capterait
    // les notifications d'autres salons créées par les tests précédents dans la même seconde.
    expect(v1[0].event_id).toBe(e.id);
    expect(
      (await notes(users.v1, 'chat_messages')).filter(
        (n) => n.event_id === e.id,
      ),
    ).toHaveLength(0);
    // Édition : mention déjà notifiée = rien ; nouvelle mention = notifiée une fois
    await messages.edit(m.id, users.owner, {
      body: '@Accueil @manager merci',
      mentions: {
        tasks: [e.taskId],
        users: [users.v1.userId, users.manager.userId],
      },
    });
    await messages.edit(m.id, users.owner, {
      body: '@manager',
      mentions: { users: [users.manager.userId] },
    });
    expect(await notes(users.v1, 'chat_mention')).toHaveLength(1);
    expect(await notes(users.manager, 'chat_mention')).toHaveLength(1);
    // Mention par un bénévole : préférence e-mail respectée ; jamais d'auto-notification
    await prisma.chat_preference.create({
      data: { user_id: users.co.userId, mention_email: false },
    });
    const byVolunteer = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: '@co @v1',
      mentions: { users: [users.co.userId, users.v1.userId] },
    });
    const co = (await notes(users.co, 'chat_mention')).filter(
      (n) => n.resource_id === byVolunteer.id,
    );
    expect(co).toHaveLength(1);
    expect(co[0].email).toBeNull();
    expect(await notes(users.v1, 'chat_mention')).toHaveLength(1);
  });

  it('notifications regroupées par salon, silencieux, réponses, non-lus et lecture', async () => {
    const e = await makeEvent();
    await prisma.notification.deleteMany({ where: { user_id: { in: ids() } } });
    await messages.setMuted(e.roomId, users.v2, true);
    const first = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'a',
    });
    await messages.send(e.roomId, users.v1, { clientId: cid(), body: 'b' });
    expect(await notes(users.owner, 'chat_messages')).toHaveLength(1);
    expect(await notes(users.v2, 'chat_messages')).toHaveLength(0);
    // Compteurs : propres messages jamais non lus, silencieux conservé
    const unread = async (u: AuthUser) => (await chat.room(e.roomId, u)).unread;
    expect(await unread(users.v1)).toBe(0);
    expect(await unread(users.v2)).toBe(2);
    await messages.markRead(e.roomId, users.owner, first.id);
    expect(await unread(users.owner)).toBe(1);
    // Lecture monotone : un ancien identifiant ne fait pas reculer
    await messages.markRead(e.roomId, users.owner, 0);
    expect(await unread(users.owner)).toBe(1);
    await messages.markRead(e.roomId, users.owner);
    expect(await unread(users.owner)).toBe(0);
    expect(
      (await notes(users.owner, 'chat_messages')).every((n) => n.read_at),
    ).toBe(true);
    await messages.send(e.roomId, users.v1, { clientId: cid(), body: 'c' });
    expect(await notes(users.owner, 'chat_messages')).toHaveLength(2);
    // Réponse directe : silencieux = aucune notification ; sinon notification, e-mail désactivé par défaut
    const fromV2 = await messages.send(e.roomId, users.v2, {
      clientId: cid(),
      body: 'q',
    });
    const fromOwner = await messages.send(e.roomId, users.owner, {
      clientId: cid(),
      body: 'q2',
    });
    await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'r',
      replyToId: fromV2.id,
    });
    await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'r2',
      replyToId: fromOwner.id,
    });
    expect(await notes(users.v2, 'chat_reply')).toHaveLength(0);
    const reply = await notes(users.owner, 'chat_reply');
    expect(reply).toHaveLength(1);
    expect(reply[0].email).toBeNull();
    // Liste paginée et filtres côté serveur
    const rooms = await chat.listRooms(users.v2, {
      filter: 'unread',
      limit: 1,
    });
    expect(rooms.items[0].id).toBe(e.roomId);
    expect(rooms.items[0].muted).toBe(true);
    expect((await chat.unreadTotal(users.v2)).total).toBeGreaterThan(0);
  });

  it('épinglage : équipe seule, 10 au plus sous concurrence, première notification seulement', async () => {
    const e = await makeEvent();
    const created = await Promise.all(
      Array.from({ length: 11 }, (_v, i) =>
        prisma.chat_message.create({
          data: {
            room_id: e.roomId,
            author_id: users.v1.userId,
            author_role: 'volunteer',
            body: `p${i}`,
          },
        }),
      ),
    );
    expect(codeOf(await fail(messages.pin(created[0].id, users.v1)))).toBe(
      'CHAT_PIN_FORBIDDEN',
    );
    const results = await Promise.allSettled(
      created.map((m, i) => messages.pin(m.id, i % 2 ? users.co : users.owner)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(codeOf((rejected as PromiseRejectedResult).reason)).toBe(
      'CHAT_PIN_LIMIT',
    );
    expect(await prisma.chat_pin.count({ where: { room_id: e.roomId } })).toBe(
      10,
    );
    const target = created.find((_m, i) => results[i].status === 'fulfilled')!;
    const pinNotes = async () =>
      (await notes(users.v2, 'chat_pinned')).filter(
        (n) => n.resource_id === target.id,
      );
    expect(await pinNotes()).toHaveLength(1);
    expect((await pinNotes())[0].email).not.toBeNull();
    await messages.unpin(target.id, users.owner);
    await messages.pin(target.id, users.owner);
    expect(await pinNotes()).toHaveLength(1);
  });

  it('annonces : équipe seule, confirmation facultative, suivi réservé à l’équipe', async () => {
    const e = await makeEvent();
    expect(
      codeOf(
        await fail(
          messages.announce(e.roomId, users.v1, {
            clientId: cid(),
            title: 'T',
            body: 'B',
          }),
        ),
      ),
    ).toBe('CHAT_ANNOUNCE_FORBIDDEN');
    const a = await messages.announce(e.roomId, users.co, {
      clientId: cid(),
      title: 'Rendez-vous',
      body: '8 h devant la salle',
      requiresAck: true,
    });
    expect(a.kind).toBe('announcement');
    const n = await notes(users.v1, 'chat_announcement');
    expect(n).toHaveLength(1);
    expect(n[0].email).not.toBeNull();
    expect(n[0].body).not.toContain('8 h');
    const acked = await messages.ack(a.id, users.v1);
    expect(acked.ackedByMe).toBe(true);
    await messages.ack(a.id, users.v1);
    expect(codeOf(await fail(messages.acks(a.id, users.v2)))).toBe(
      'EVENT_TEAM_ONLY',
    );
    const track = await messages.acks(a.id, users.owner);
    expect(track.acknowledged).toBe(1);
    expect(
      track.participants.find((p) => p.userId === users.v1.userId)?.ackedAt,
    ).not.toBeNull();
  });

  it('révocation temps réel : droits et sessions recalculés à chaque diffusion', async () => {
    const e = await makeEvent();
    const [s1, s2, sOwner] = fakeSockets(e.roomId, [
      users.v1,
      users.v2,
      users.owner,
    ]);
    await cancelAssignment(e.id, users.v2);
    await prisma.user.update({
      where: { id: users.owner.userId },
      data: { refreshToken: null },
    });
    await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'secret',
    });
    expect(s1.emitted.some((x) => x.event === 'message:new')).toBe(true);
    expect(s2.emitted.map((x) => x.event)).toEqual(['room:revoked']);
    expect(sOwner.emitted.map((x) => x.event)).toEqual(['auth:revoked']);
    expect(sOwner.disconnected).toBe(true);
    await prisma.user.update({
      where: { id: users.owner.userId },
      data: { refreshToken: 'session' },
    });
    // Et l'API REST refuse immédiatement l'ancien participant
    expect(codeOf(await fail(messages.list(e.roomId, users.v2, {})))).toBe(
      'CHAT_ROOM_NOT_FOUND',
    );
  });

  it('e-mails revérifiés à l’envoi : accès perdu, message supprimé, préférences', async () => {
    const e = await makeEvent();
    const m = await messages.send(e.roomId, users.owner, {
      clientId: cid(),
      body: '@v1',
      mentions: { users: [users.v1.userId] },
    });
    const n = (await notes(users.v1, 'chat_mention'))[0];
    expect(await chatEmailSkip(prisma, n)).toBeNull();
    await cancelAssignment(e.id, users.v1);
    expect(await chatEmailSkip(prisma, n)).toBe('NO_ACCESS');
    await messages.remove(m.id, users.owner);
    expect(await chatEmailSkip(prisma, n)).toBe('OBSOLETE');
  });

  it('avertissement de suppression J+7 unique, recalculé si l’échéance change', async () => {
    const e = await makeEvent();
    await prisma.event.update({
      where: { id: e.id },
      data: { status: event_status.cancelled, cancelled_at: ago(1) },
    });
    await lifecycle.warnExpiries();
    await lifecycle.warnExpiries();
    const warn = await notes(users.v1, 'chat_expiry_warning');
    expect(warn.filter((w) => w.resource_id === e.roomId)).toHaveLength(1);
    expect(warn[0].email).not.toBeNull();
    await prisma.event.update({
      where: { id: e.id },
      data: { cancelled_at: ago(0.5) },
    });
    await lifecycle.warnExpiries();
    expect(
      (await notes(users.v1, 'chat_expiry_warning')).filter(
        (w) => w.resource_id === e.roomId,
      ),
    ).toHaveLength(2);
  });

  it('récapitulatif : non-lus seulement, silencieux exclu, jamais renvoyé sans nouveauté', async () => {
    // Salons des tests précédents vidés : seul ce salon compte
    await prisma.chat_message.deleteMany({
      where: { room: { event: { organization_id: orgA } } },
    });
    const e = await makeEvent();
    await messages.setMuted(e.roomId, users.v2, true);
    await messages.send(e.roomId, users.owner, {
      clientId: cid(),
      body: 'info',
    });
    await prisma.notification.deleteMany({
      where: { user_id: { in: ids() }, kind: 'chat_digest' },
    });
    await lifecycle.sendDigests();
    const digest = await notes(users.v1, 'chat_digest');
    expect(digest).toHaveLength(1);
    expect(digest[0].read_at).not.toBeNull();
    expect(digest[0].email).not.toBeNull();
    expect(digest[0].body).not.toContain('info');
    expect(await notes(users.v2, 'chat_digest')).toHaveLength(0);
    expect(await notes(users.owner, 'chat_digest')).toHaveLength(0);
    // Période écoulée mais rien de nouveau : aucun envoi
    await prisma.chat_preference.update({
      where: { user_id: users.v1.userId },
      data: { digest_sent_at: ago(48) },
    });
    await lifecycle.sendDigests();
    expect(await notes(users.v1, 'chat_digest')).toHaveLength(1);
  });

  it('badges mis en avant : seuls des badges acquis, sélection automatique par défaut', async () => {
    expect((await chat.featuredBadges(users.v1)).mode).toBe('auto');
    expect(
      codeOf(await fail(chat.setFeaturedBadges(users.v1, ['inconnu']))),
    ).toBe('CHAT_FEATURED_NOT_EARNED');
    expect((await chat.setFeaturedBadges(users.v1, [])).mode).toBe('custom');
    expect((await chat.setFeaturedBadges(users.v1, null)).mode).toBe('auto');
  });

  it('délégués : notifications d’équipe opérationnelles, anonymisation des messages', async () => {
    const e = await makeEvent();
    const team = await prisma.$transaction((tx) => eventTeam(tx, e.id));
    const withDelegates = await prisma.$transaction((tx) =>
      eventTeam(tx, e.id, { delegates: true }),
    );
    expect(team).not.toContain(users.co.userId);
    expect(withDelegates).toContain(users.co.userId);

    const m = await messages.send(e.roomId, users.v1, {
      clientId: cid(),
      body: 'à anonymiser',
    });
    await messages.react(m.id, users.v1, { emoji: '👍', active: true });
    await prisma.$transaction((tx) => anonymizeChatRoles(tx, users.v1.userId));
    const row = await prisma.chat_message.findUniqueOrThrow({
      where: { id: m.id },
    });
    expect(row.author_id).toBeNull();
    expect(
      await prisma.chat_reaction.count({ where: { user_id: users.v1.userId } }),
    ).toBe(0);
    expect(
      statusOf(await fail(messages.edit(m.id, users.v1, { body: 'x' }))),
    ).toBe(403);
  });
});
