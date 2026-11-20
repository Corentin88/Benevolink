/**
 * Lot 7a — socle du chat événementiel : accès selon affectation, isolation, co-organisateurs,
 * révocation, cycle de vie (missions after, 24 h, 7 jours, annulation, réouverture),
 * suspension, concurrence. Base benevolink_test, vrais services et Prisma.
 */
import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  event_status,
  organization_status,
  task_status,
  task_slot_status,
  task_type,
  user_apply_task_state,
  user_role,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { ChatAccessService } from './chat-access.service';
import { ChatService } from './chat.service';
import { ChatPresenceService } from './chat-presence.service';
import { PrincipalTransferService } from './principal-transfer.service';
import { anonymizeChatRoles } from './chat-anonymize';

jest.setTimeout(30_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.7a.${SUFFIX}@test.fr`;
const H = 3_600_000;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);
const statusOf = (e: unknown) => (e as HttpException).getStatus();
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

type Name =
  | 'owner'
  | 'manager'
  | 'ownerB'
  | 'admin'
  | 'outsider'
  | 'v1'
  | 'v2'
  | 'v3';

describe('Chat événementiel — socle (intégration)', () => {
  let prisma: PrismaService;
  let chat: ChatService;
  let access: ChatAccessService;
  let resources: ResourceAccessService;
  let orgA: number;
  let orgB: number;
  let addressId: number;
  const users: Record<Name, AuthUser> = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.7a.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const evts = (
      await prisma.event.findMany({
        where: { organization_id: { in: orgs.map((o) => o.id) } },
        select: { id: true },
      })
    ).map((e) => e.id);
    const taskWhere = { task: { event_id: { in: evts } } };
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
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
    await prisma.profil.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  };

  /** Événement avec une mission during (−2 h → +2 h par défaut) et un salon. */
  const makeEvent = async (
    o: {
      org?: number;
      status?: event_status;
      start?: Date;
      end?: Date;
      principal?: number | null;
    } = {},
  ) => {
    const event = await prisma.event.create({
      data: {
        name: 'Fête 7a',
        description: 'Test 7a',
        address_id: addressId,
        organization_id: o.org ?? orgA,
        status: o.status ?? event_status.published,
        start: o.start ?? ago(3),
        end: o.end ?? ago(-3),
        principal_organizer_id:
          o.principal === undefined ? users.owner.userId : o.principal,
        chat_room: { create: {} },
      },
      include: { chat_room: true },
    });
    // Mission during sur toute la durée de l'événement
    const task = await addTask(
      event.id,
      task_type.during,
      event.start!,
      event.end!,
    );
    return { id: event.id, roomId: event.chat_room!.id, ...task };
  };

  const addTask = async (
    eventId: number,
    type: task_type,
    start: Date,
    end: Date,
  ) => {
    const task = await prisma.task.create({
      data: {
        name: `Mission ${type}`,
        description: 'Mission',
        status: task_status.in_progress,
        type,
        number_of_volunteer: 5,
        start,
        end,
        event_id: eventId,
        slot_task: [],
      },
    });
    const slot = await prisma.task_slot.create({
      data: { task_id: task.id, start, end, capacity: 5 },
    });
    return { taskId: task.id, slotId: slot.id };
  };

  const assign = (
    e: { taskId: number; slotId: number },
    user: AuthUser,
    status: assignment_status = assignment_status.active,
    cancelledAt: Date | null = null,
  ) =>
    prisma.task_assign.create({
      data: {
        task_id: e.taskId,
        slot_id: e.slotId,
        user_id: user.userId,
        active_slot_id:
          status === assignment_status.cancelled ? null : e.slotId,
        status,
        cancelled_at: cancelledAt,
        slot_task: [],
      },
    });

  const roleIn = async (eventId: number, user: AuthUser) => {
    try {
      return (await access.forEvent(eventId, user.userId)).access.role;
    } catch (e) {
      if (statusOf(e) === 404) return null;
      throw e;
    }
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ChatService,
        ChatPresenceService,
        ChatAccessService,
        PrincipalTransferService,
        ResourceAccessService,
        PrismaService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    chat = moduleRef.get(ChatService);
    access = moduleRef.get(ChatAccessService);
    resources = moduleRef.get(ResourceAccessService);
    await purge();
    for (const name of [
      'owner',
      'manager',
      'ownerB',
      'admin',
      'outsider',
      'v1',
      'v2',
      'v3',
    ] as const) {
      const role = name === 'admin' ? user_role.admin : user_role.volunteer;
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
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
    const org = async (owner: AuthUser, label: string) =>
      (
        await prisma.organization.create({
          data: {
            name: `Asso 7a ${label} ${SUFFIX}`,
            description: 'Association de test 7a',
            user_id: owner.userId,
            address_id: addressId,
          },
        })
      ).id;
    orgA = await org(users.owner, 'A');
    orgB = await org(users.ownerB, 'B');
    await prisma.organization_manager.create({
      data: { organization_id: orgA, user_id: users.manager.userId },
    });
  });

  afterAll(async () => {
    await purge();
    await prisma.$disconnect();
  });

  it('accès selon candidature et affectation ; tiers, admin et autre association refusés', async () => {
    const e = await makeEvent();
    await assign(e, users.v1);
    // v2 : candidature en attente, v3 : liste d'attente — aucune affectation
    await prisma.user_apply_task.create({
      data: {
        task_id: e.taskId,
        slot_id: e.slotId,
        user_id: users.v2.userId,
        state: user_apply_task_state.in_progress,
        slot_task: [],
      },
    });
    await prisma.user_apply_task.create({
      data: {
        task_id: e.taskId,
        slot_id: e.slotId,
        user_id: users.v3.userId,
        state: user_apply_task_state.waitlisted,
        slot_task: [],
      },
    });
    expect(await roleIn(e.id, users.owner)).toBe('principal');
    expect(await roleIn(e.id, users.manager)).toBe('manager');
    expect(await roleIn(e.id, users.v1)).toBe('volunteer');
    for (const name of ['v2', 'v3', 'outsider', 'admin', 'ownerB'] as const)
      expect(await roleIn(e.id, users[name])).toBeNull();
    // Isolation : événement de l'association B
    const b = await makeEvent({ org: orgB, principal: users.ownerB.userId });
    expect(await roleIn(b.id, users.owner)).toBeNull();
    expect(await roleIn(b.id, users.v1)).toBeNull();
    expect(codeOf(await fail(chat.room(b.roomId, users.owner)))).toBe(
      'CHAT_ROOM_NOT_FOUND',
    );
    const rooms = (await chat.listRooms(users.v1)).items.map((r) => r.id);
    expect(rooms).toContain(e.roomId);
    expect(rooms).not.toContain(b.roomId);
    expect((await chat.listRooms(users.admin)).items).toEqual([]);
  });

  it('participants : identité minimale, sans coordonnées ni nom complet', async () => {
    const e = await makeEvent();
    await assign(e, users.v1);
    const list = (await chat.participants(e.roomId, users.v1)).participants;
    expect(list.map((p) => p.role)).toEqual([
      'principal',
      'manager',
      'volunteer',
    ]);
    const v1 = list.find((p) => p.userId === users.v1.userId)!;
    expect(v1).toEqual({
      userId: users.v1.userId,
      firstName: 'v1',
      lastInitial: 'S.',
      photo: null,
      role: 'volunteer',
      missions: [{ taskId: e.taskId, name: 'Mission during' }],
      // Lot 7c : karma actuel (nombre seul), événements réalisés, badges, présence
      karma: 100,
      realizedEvents: 0,
      badges: [],
      presence: 'offline',
      // Lot 7h : droits du lecteur (bénévole) sur ce participant
      moderation: { warn: false, exclude: false },
    });
    expect(JSON.stringify(list)).not.toMatch(/Secret|0600000000|@test\.fr/);
  });

  it('brouillon : équipe seule, bénévole affecté refusé', async () => {
    const e = await makeEvent({ status: event_status.draft });
    await assign(e, users.v1);
    expect(await roleIn(e.id, users.v1)).toBeNull();
    const room = await chat.room(e.roomId, users.manager);
    expect(room.state).toBe('team_only');
    expect(room.permissions.write).toBe(true);
    const list = (await chat.participants(e.roomId, users.owner)).participants;
    expect(list.some((p) => p.role === 'volunteer')).toBe(false);
  });

  it('principal : gestionnaire créateur, propriétaire en repli s’il quitte l’association', async () => {
    const e = await makeEvent({ principal: users.manager.userId });
    expect(await roleIn(e.id, users.manager)).toBe('principal');
    expect(await roleIn(e.id, users.owner)).toBe('manager');
    // Le propriétaire n'est pas le principal : il ne désigne pas
    await assign(e, users.v1);
    expect(
      codeOf(await fail(chat.designate(e.id, users.v1.userId, users.owner))),
    ).toBe('PRINCIPAL_ONLY');
    await prisma.organization_manager.deleteMany({
      where: { organization_id: orgA, user_id: users.manager.userId },
    });
    try {
      expect(await roleIn(e.id, users.owner)).toBe('principal');
      expect(await roleIn(e.id, users.manager)).toBeNull();
    } finally {
      await prisma.organization_manager.create({
        data: { organization_id: orgA, user_id: users.manager.userId },
      });
    }
  });

  it('désignation et retrait d’un co-organisateur, historique conservé, droits recalculés', async () => {
    const e = await makeEvent();
    await assign(e, users.v1);
    const after = await chat.designate(e.id, users.v1.userId, users.owner);
    expect(after.coOrganizers.map((c) => c.userId)).toEqual([users.v1.userId]);
    const ctx = await access.forEvent(e.id, users.v1.userId);
    expect(ctx.access.role).toBe('co_organizer');
    expect(ctx.access.permissions).toMatchObject({
      moderate: true,
      pin: true,
      announce: true,
      manageCoOrganizers: false,
    });
    // Le co-organisateur ne désigne ni ne retire personne
    await assign(e, users.v2);
    expect(
      codeOf(await fail(chat.designate(e.id, users.v2.userId, users.v1))),
    ).toBe('PRINCIPAL_ONLY');
    // Un bénévole ne voit pas la gestion des co-organisateurs
    expect(codeOf(await fail(chat.coOrganizers(e.id, users.v2)))).toBe(
      'EVENT_TEAM_ONLY',
    );
    // Non éligibles : tiers, principal lui-même, doublon
    expect(
      codeOf(
        await fail(chat.designate(e.id, users.outsider.userId, users.owner)),
      ),
    ).toBe('CO_ORGANIZER_NOT_ELIGIBLE');
    expect(
      codeOf(await fail(chat.designate(e.id, users.owner.userId, users.owner))),
    ).toBe('CO_ORGANIZER_IS_PRINCIPAL');
    expect(
      codeOf(await fail(chat.designate(e.id, users.v1.userId, users.owner))),
    ).toBe('ALREADY_CO_ORGANIZER');

    const removed = await chat.remove(
      e.id,
      users.v1.userId,
      'Fin de mission',
      users.owner,
    );
    expect(removed.coOrganizers).toEqual([]);
    expect(removed.history[0]).toMatchObject({
      removalReason: 'Fin de mission',
      automatic: false,
    });
    expect(removed.history[0].removedBy?.userId).toBe(users.owner.userId);
    expect(await roleIn(e.id, users.v1)).toBe('volunteer');
    expect(
      codeOf(
        await fail(chat.remove(e.id, users.v1.userId, undefined, users.owner)),
      ),
    ).toBe('CO_ORGANIZER_NOT_FOUND');
    // Nouvelle désignation possible (nouvelle ligne)
    await chat.designate(e.id, users.v1.userId, users.owner);
    expect(
      await prisma.event_co_organizer.count({ where: { event_id: e.id } }),
    ).toBe(2);
  });

  it('co-organisateur : aucun privilège global ni sur les autres événements', async () => {
    const e = await makeEvent();
    const other = await makeEvent();
    await assign(e, users.v3);
    await chat.designate(e.id, users.v3.userId, users.owner);
    expect(await roleIn(other.id, users.v3)).toBeNull();
    expect(await resources.isOrganizer(users.v3.userId)).toBe(false);
    await expect(
      resources.assertCanManageEvent(e.id, users.v3),
    ).rejects.toThrow();
    await expect(
      resources.assertCanManageOrganization(orgA, users.v3),
    ).rejects.toThrow();
    // Retrait après perte de l'affectation : plus aucun accès
    await prisma.task_assign.updateMany({
      where: { user_id: users.v3.userId, task_id: e.taskId },
      data: {
        status: assignment_status.cancelled,
        active_slot_id: null,
        cancelled_at: new Date(),
      },
    });
    expect(await roleIn(e.id, users.v3)).toBe('co_organizer');
    await chat.remove(e.id, users.v3.userId, undefined, users.owner);
    expect(await roleIn(e.id, users.v3)).toBeNull();
  });

  it('révocation à la perte de la dernière affectation ; accès conservé si une autre subsiste ou reconfirmation en attente', async () => {
    const e = await makeEvent();
    const second = await addTask(e.id, task_type.during, ago(1), ago(-1));
    const a1 = await assign(e, users.v1);
    const a2 = await assign(second, users.v1, assignment_status.change_pending);
    const cancel = (id: number) =>
      prisma.task_assign.update({
        where: { id },
        data: {
          status: assignment_status.cancelled,
          active_slot_id: null,
          cancelled_at: new Date(),
        },
      });
    await cancel(a1.id);
    expect(await roleIn(e.id, users.v1)).toBe('volunteer');
    await cancel(a2.id);
    expect(await roleIn(e.id, users.v1)).toBeNull();
    expect(
      (await chat.listRooms(users.v1)).items.map((r) => r.id),
    ).not.toContain(e.roomId);
  });

  it('clôture : les missions after prolongent le salon ; lecture seule après 24 h ; expiré après 7 jours', async () => {
    const withAfter = await makeEvent({
      status: event_status.end,
      start: ago(40),
      end: ago(30),
    });
    const afterEnd = ago(10);
    await addTask(withAfter.id, task_type.after, ago(14), afterEnd);
    await assign(withAfter, users.v1);
    let room = await chat.room(withAfter.roomId, users.v1);
    expect(room.state).toBe('open');
    expect(room.readOnlyAt!.getTime()).toBe(afterEnd.getTime() + 24 * H);

    // Mission after annulée : ne compte plus
    await prisma.task_slot.updateMany({
      where: { task: { event_id: withAfter.id, type: task_type.after } },
      data: { status: task_slot_status.cancelled },
    });
    room = await chat.room(withAfter.roomId, users.v1);
    expect(room.state).toBe('read_only');
    expect(room.permissions).toMatchObject({
      read: true,
      report: true,
      write: false,
    });
    const owner = await chat.room(withAfter.roomId, users.owner);
    expect(owner.permissions).toMatchObject({
      moderate: true,
      pin: false,
      write: false,
    });

    const old = await makeEvent({
      status: event_status.end,
      start: ago(200),
      end: ago(190),
    });
    await prisma.task_slot.updateMany({
      where: { task: { event_id: old.id } },
      data: { start: ago(195), end: ago(191) },
    });
    await assign(old, users.v1);
    const expired = await chat.room(old.roomId, users.v1);
    expect(expired.state).toBe('expired');
    expect(expired.permissions.read).toBe(false);
    expect(codeOf(await fail(chat.participants(old.roomId, users.v1)))).toBe(
      'CHAT_EXPIRED',
    );
    // Délégation métier indépendante du salon : désignation encore possible (évaluations)
    await chat.designate(old.id, users.v1.userId, users.owner);
    expect((await chat.room(old.roomId, users.v1)).permissions.read).toBe(
      false,
    );
    expect(
      (await chat.listRooms(users.v1)).items.map((r) => r.id),
    ).not.toContain(old.roomId);
  });

  it('annulation : lecture seule immédiate pour les affectés au moment de l’annulation, expirée après 7 jours', async () => {
    const cancelledAt = ago(1);
    const e = await makeEvent({ status: event_status.cancelled });
    await prisma.event.update({
      where: { id: e.id },
      data: { cancelled_at: cancelledAt },
    });
    // v1 : affectation annulée PAR l'annulation ; v2 : désisté auparavant
    await assign(e, users.v1, assignment_status.cancelled, cancelledAt);
    await assign(e, users.v2, assignment_status.cancelled, ago(5));
    const room = await chat.room(e.roomId, users.v1);
    expect(room.state).toBe('read_only');
    expect(room.permissions.write).toBe(false);
    expect(await roleIn(e.id, users.v2)).toBeNull();

    await prisma.event.update({
      where: { id: e.id },
      data: { cancelled_at: ago(169) },
    });
    await prisma.task_assign.updateMany({
      where: { task_id: e.taskId, user_id: users.v1.userId },
      data: { cancelled_at: ago(169) },
    });
    expect((await chat.room(e.roomId, users.v1)).state).toBe('expired');
  });

  it('réouverture : droits et échéances recalculés', async () => {
    const e = await makeEvent({
      status: event_status.end,
      start: ago(60),
      end: ago(50),
    });
    await prisma.task_slot.updateMany({
      where: { task: { event_id: e.id } },
      data: { start: ago(55), end: ago(52) },
    });
    await assign(e, users.v1);
    expect((await chat.room(e.roomId, users.v1)).state).toBe('read_only');
    // Réouverture légitime : nouvelles dates à venir, statut publié
    const newEnd = ago(-20);
    await prisma.event.update({
      where: { id: e.id },
      data: {
        status: event_status.published,
        start: ago(-10),
        end: newEnd,
        closed_at: null,
      },
    });
    await prisma.task_slot.updateMany({
      where: { task: { event_id: e.id } },
      data: { start: ago(-11), end: ago(-15) },
    });
    const room = await chat.room(e.roomId, users.v1);
    expect(room.state).toBe('open');
    expect(room.permissions.write).toBe(true);
    expect(room.effectiveEndAt!.getTime()).toBe(newEnd.getTime());
  });

  it('association suspendue : bénévoles refusés, équipe en lecture seule ; compte supprimé refusé', async () => {
    const e = await makeEvent();
    await assign(e, users.v1);
    await prisma.organization.update({
      where: { id: orgA },
      data: { status: organization_status.suspended },
    });
    try {
      expect(await roleIn(e.id, users.v1)).toBeNull();
      const room = await chat.room(e.roomId, users.owner);
      expect(room.permissions).toMatchObject({ read: true, write: false });
    } finally {
      await prisma.organization.update({
        where: { id: orgA },
        data: { status: organization_status.active },
      });
    }
    // Compte anonymisé : plus de rôle, désignations closes automatiquement
    await chat.designate(e.id, users.v1.userId, users.owner);
    await prisma.$transaction(async (tx) => {
      await anonymizeChatRoles(tx, users.v1.userId);
      await tx.user.update({
        where: { id: users.v1.userId },
        data: { deleted_at: new Date() },
      });
    });
    try {
      expect(await roleIn(e.id, users.v1)).toBeNull();
      const history = await chat.coOrganizers(e.id, users.owner);
      expect(history.coOrganizers).toEqual([]);
      expect(history.history[0]).toMatchObject({
        automatic: true,
        removalReason: 'Compte supprimé',
      });
    } finally {
      await prisma.user.update({
        where: { id: users.v1.userId },
        data: { deleted_at: null },
      });
    }
  });

  it('concurrence : désignations simultanées = une seule active ; désignation et retrait sérialisés', async () => {
    const e = await makeEvent();
    await assign(e, users.v2);
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        chat.designate(e.id, users.v2.userId, users.owner),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results)
      if (r.status === 'rejected')
        expect(codeOf(r.reason)).toBe('ALREADY_CO_ORGANIZER');
    const both = await Promise.allSettled([
      chat.remove(e.id, users.v2.userId, undefined, users.owner),
      chat.remove(e.id, users.v2.userId, undefined, users.owner),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.event_co_organizer.count({
        where: { event_id: e.id, active_user_id: { not: null } },
      }),
    ).toBe(0);
  });
});
