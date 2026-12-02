/**
 * Lot 7a — délégation événementielle avec les vrais services métier : un co-organisateur
 * pointe, statue et évalue sur SON événement, jamais pour lui-même ni sur un autre événement ;
 * transfert de la responsabilité principale (acceptation, péremption, concurrence).
 * Base benevolink_test.
 */
import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_status,
  task_status,
  task_type,
  user_apply_task_state,
  user_role,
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
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import { ChatAccessService } from './chat-access.service';
import { ChatService } from './chat.service';
import { ChatPresenceService } from './chat-presence.service';
import { PrincipalTransferService } from './principal-transfer.service';
import { anonymizeChatRoles } from './chat-anonymize';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

jest.setTimeout(60_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.7adel.${SUFFIX}@test.fr`;
const H = 3_600_000;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const r = (e as HttpException).getResponse?.() as
      | { code?: string }
      | string
      | undefined;
    return typeof r === 'object' && r?.code
      ? r.code
      : (e as HttpException).getStatus?.();
  }
  throw new Error('Échec attendu');
};
const VOL = { punctuality: 5, communication: 4, commitment: 5 };

type Name = 'owner' | 'manager' | 'outsider' | 'co' | 'v2' | 'v3';

describe('Délégation événementielle et transfert du principal (intégration)', () => {
  let prisma: PrismaService;
  let access: ResourceAccessService;
  let chat: ChatService;
  let transfers: PrincipalTransferService;
  let attendance: AttendanceService;
  let applications: ApplicationService;
  let appQueries: ApplicationQueryService;
  let reviews: ReviewService;
  let orgId: number;
  let addressId: number;
  const users: Record<Name, AuthUser> = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.7adel.', endsWith: '@test.fr' } },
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
    await prisma.review.deleteMany({
      where: { window: { event_id: { in: evts } } },
    });
    await prisma.review_window.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.karma_entry.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.karma_account.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.achievement_fact.deleteMany({
      where: { owner_type: 'volunteer', owner_id: { in: ids } },
    });
    await prisma.badge_sync.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.karma_sync.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.attendance_record.updateMany({
      where: { assignment: taskWhere },
      data: { correction_of_id: null },
    });
    await prisma.attendance_record.deleteMany({
      where: { assignment: taskWhere },
    });
    await prisma.waitlist_offer.deleteMany({ where: { slot: taskWhere } });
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

  /** Événement avec deux créneaux d'une mission during, salon, principal = propriétaire. */
  const makeEvent = async (status: event_status, start: Date, end: Date) => {
    const event = await prisma.event.create({
      data: {
        name: 'Fête 7a délégation',
        description: 'Test',
        address_id: addressId,
        organization_id: orgId,
        status,
        start,
        end,
        closed_at: status === event_status.end ? end : null,
        principal_organizer_id: users.owner.userId,
        chat_room: { create: {} },
      },
    });
    const task = await prisma.task.create({
      data: {
        name: 'Accueil',
        description: 'Accueil',
        status: task_status.in_progress,
        type: task_type.during,
        number_of_volunteer: 4,
        start,
        end,
        event_id: event.id,
        slot_task: [],
      },
    });
    const slot = () =>
      prisma.task_slot.create({
        data: { task_id: task.id, start, end, capacity: 4 },
      });
    return {
      id: event.id,
      taskId: task.id,
      s1: await slot(),
      s2: await slot(),
    };
  };

  const assign = (e: { taskId: number }, slotId: number, user: AuthUser) =>
    prisma.task_assign.create({
      data: {
        task_id: e.taskId,
        slot_id: slotId,
        user_id: user.userId,
        active_slot_id: slotId,
        slot_task: [],
      },
    });

  const designateCo = async (eventId: number) => {
    await chat.designate(eventId, users.co.userId, users.owner);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ResourceAccessService,
        ChatAccessService,
        ChatService,
        ChatPresenceService,
        PrincipalTransferService,
        AttendanceService,
        RewardSyncService,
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
    access = moduleRef.get(ResourceAccessService);
    chat = moduleRef.get(ChatService);
    transfers = moduleRef.get(PrincipalTransferService);
    attendance = moduleRef.get(AttendanceService);
    applications = moduleRef.get(ApplicationService);
    appQueries = moduleRef.get(ApplicationQueryService);
    reviews = moduleRef.get(ReviewService);
    await purge();
    for (const name of [
      'owner',
      'manager',
      'outsider',
      'co',
      'v2',
      'v3',
    ] as const) {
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
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 7a délégation ${SUFFIX}`,
          description: 'Association de test',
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
    await purge();
    await prisma.$disconnect();
  });

  it('pointage et évaluation par le co-organisateur : jamais pour lui-même ; autre événement refusé', async () => {
    const e = await makeEvent(event_status.end, ago(8), ago(4));
    const other = await makeEvent(event_status.end, ago(8), ago(4));
    const aCo = await assign(e, e.s1.id, users.co);
    const aV2 = await assign(e, e.s1.id, users.v2);
    const aOther = await assign(other, other.s1.id, users.v2);
    await designateCo(e.id);

    // Pointage d'un autre bénévole : autorisé ; sa propre participation : refusée
    await attendance.record(
      aV2.id,
      { outcome: 'present', expectedRecordId: null },
      users.co,
    );
    expect(
      await codeOf(
        attendance.record(
          aCo.id,
          { outcome: 'present', expectedRecordId: null },
          users.co,
        ),
      ),
    ).toBe('SELF_ATTENDANCE');
    // Autre événement de la même association : aucun droit
    expect(
      await codeOf(
        attendance.record(
          aOther.id,
          { outcome: 'present', expectedRecordId: null },
          users.co,
        ),
      ),
    ).toBe(403);
    expect(await codeOf(attendance.eventAttendance(other.id, users.co))).toBe(
      403,
    );

    // Évaluation : v2 validé par un autre → fenêtre ouverte, le co-organisateur évalue
    const submitted = await reviews.submitVolunteerReview(
      e.id,
      users.v2.userId,
      VOL,
      users.co,
    );
    expect(submitted).toBeDefined();
    // Sa propre évaluation : refusée (même après validation par le propriétaire)
    await attendance.record(
      aCo.id,
      { outcome: 'present', expectedRecordId: null },
      users.owner,
    );
    expect(
      await codeOf(
        reviews.submitVolunteerReview(e.id, users.co.userId, VOL, users.co),
      ),
    ).toBe('SELF_REVIEW');
    expect(
      await codeOf(
        reviews.submitVolunteerReview(other.id, users.v2.userId, VOL, users.co),
      ),
    ).toBe(403);

    // Retrait de la délégation : plus aucun droit métier (affectation réalisée conservée)
    await chat.remove(e.id, users.co.userId, undefined, users.owner);
    expect(await codeOf(attendance.eventAttendance(e.id, users.co))).toBe(403);
  });

  it('candidatures : le co-organisateur statue pour autrui, jamais pour lui-même ; aucune édition de l’événement', async () => {
    const e = await makeEvent(event_status.published, ago(-24), ago(-28));
    await assign(e, e.s1.id, users.co);
    await designateCo(e.id);
    const apply = (user: AuthUser) =>
      prisma.user_apply_task.create({
        data: {
          task_id: e.taskId,
          slot_id: e.s2.id,
          active_slot_id: e.s2.id,
          user_id: user.userId,
          state: user_apply_task_state.in_progress,
          slot_task: [],
        },
      });
    const own = await apply(users.co);
    const v3 = await apply(users.v3);
    expect(
      await codeOf(
        applications.decide(own.id, { decision: 'accept' }, users.co),
      ),
    ).toBe('SELF_DECISION');
    await applications.decide(v3.id, { decision: 'accept' }, users.co);
    expect(
      (await prisma.user_apply_task.findUniqueOrThrow({ where: { id: v3.id } }))
        .state,
    ).toBe(user_apply_task_state.accept);
    const view = await appQueries.eventApplications(e.id, users.co);
    expect(view).toBeDefined();

    // Capacités réservées : jamais par délégation
    for (const cap of [
      'edit',
      'co_organizers',
      'principal_transfer',
      'exclusion',
    ] as const)
      expect(
        await codeOf(access.assertCanManageEvent(e.id, users.co, cap)),
      ).toBe(403);
    for (const cap of [
      'tasks',
      'applications',
      'attendance',
      'reviews',
    ] as const)
      await expect(
        access.assertCanManageEvent(e.id, users.co, cap),
      ).resolves.toBeDefined();
    expect(await access.isOrganizer(users.co.userId)).toBe(false);
    expect(
      await codeOf(access.assertCanManageOrganization(orgId, users.co)),
    ).toBe(403);
    // Gestionnaire : droits existants conservés + animation du salon, sans fonction réservée
    const manager = await access.assertCanManageEvent(e.id, users.manager);
    expect(manager.capabilities.has('chat_lead')).toBe(true);
    expect(manager.capabilities.has('co_organizers')).toBe(false);
    // Délégation conservée après la perte des affectations
    await prisma.task_assign.updateMany({
      where: { task_id: e.taskId, user_id: users.co.userId },
      data: {
        status: 'cancelled',
        active_slot_id: null,
        cancelled_at: new Date(),
      },
    });
    await expect(
      access.assertCanManageEvent(e.id, users.co, 'tasks'),
    ).resolves.toBeDefined();
  });

  it('transfert : principal seul, destinataire éligible, acceptation explicite, délégué sans droit global', async () => {
    const e = await makeEvent(event_status.published, ago(-24), ago(-28));
    await assign(e, e.s1.id, users.co);
    await designateCo(e.id);
    expect(
      await codeOf(transfers.propose(e.id, users.co.userId, users.manager)),
    ).toBe('PRINCIPAL_ONLY');
    expect(
      await codeOf(transfers.propose(e.id, users.outsider.userId, users.owner)),
    ).toBe('TRANSFER_NOT_ELIGIBLE');
    expect(
      await codeOf(transfers.propose(e.id, users.owner.userId, users.owner)),
    ).toBe('TRANSFER_TO_SELF');

    const h = await transfers.propose(e.id, users.co.userId, users.owner);
    const id = h.transfers[0].id;
    expect(
      await codeOf(transfers.propose(e.id, users.manager.userId, users.owner)),
    ).toBe('TRANSFER_PENDING');
    // Seul le destinataire répond ; seul l'expéditeur annule
    expect(await codeOf(transfers.accept(id, users.manager))).toBe(
      'TRANSFER_NOT_FOUND',
    );
    expect(await codeOf(transfers.cancel(id, users.co))).toBe(
      'TRANSFER_NOT_FOUND',
    );
    expect((await transfers.mine(users.co)).map((t) => t.id)).toEqual([id]);

    const after = await transfers.accept(id, users.co);
    expect(after.principal?.userId).toBe(users.co.userId);
    expect(after.transfers[0].status).toBe('accepted');
    const role = await access.eventRole(e.id, users.co.userId);
    expect(role!.principalId).toBe(users.co.userId);
    expect(role!.isCoOrganizer).toBe(false);
    expect(role!.capabilities.has('co_organizers')).toBe(true);
    expect(role!.capabilities.has('edit')).toBe(false);
    expect(await access.isOrganizer(users.co.userId)).toBe(false);
    // Ancien principal : propriétaire, droits existants conservés, plus de fonction réservée
    const owner = await access.eventRole(e.id, users.owner.userId);
    expect(owner!.capabilities.has('edit')).toBe(true);
    expect(owner!.capabilities.has('co_organizers')).toBe(false);
    expect(
      await codeOf(chat.designate(e.id, users.v2.userId, users.owner)),
    ).toBe('PRINCIPAL_ONLY');
    // Désignation possible par le nouveau principal (ligne de co-organisateur close conservée)
    expect(
      (await chat.coOrganizers(e.id, users.co)).history[0].removalReason,
    ).toBe('Devenu organisateur principal');

    // Compte supprimé : principal effacé, repli propriétaire
    await prisma.$transaction((tx) => anonymizeChatRoles(tx, users.co.userId));
    expect(
      (await access.eventRole(e.id, users.owner.userId))!.principalId,
    ).toBe(users.owner.userId);
  });

  it('repli : principal membre qui quitte l’association → propriétaire ; demande périmée', async () => {
    const e = await makeEvent(event_status.published, ago(-24), ago(-28));
    await transfers.propose(e.id, users.manager.userId, users.owner);
    const pending = await transfers.history(e.id, users.owner);
    await transfers.accept(pending.transfers[0].id, users.manager);
    expect(
      (await access.eventRole(e.id, users.owner.userId))!.principalId,
    ).toBe(users.manager.userId);
    // Nouvelle demande vers le propriétaire, puis le gestionnaire quitte l'association
    const h = await transfers.propose(e.id, users.owner.userId, users.manager);
    await prisma.organization_manager.deleteMany({
      where: { organization_id: orgId, user_id: users.manager.userId },
    });
    try {
      expect(
        (await access.eventRole(e.id, users.owner.userId))!.principalId,
      ).toBe(users.owner.userId);
      expect(
        await codeOf(transfers.accept(h.transfers[0].id, users.owner)),
      ).toBe('TRANSFER_STALE');
      const t = await prisma.event_principal_transfer.findUniqueOrThrow({
        where: { id: h.transfers[0].id },
      });
      expect(t.status).toBe('superseded');
      expect(t.open_event_id).toBeNull();
    } finally {
      await prisma.organization_manager.create({
        data: { organization_id: orgId, user_id: users.manager.userId },
      });
    }
  });

  it('concurrence : demandes simultanées = une seule ; acceptation et annulation sérialisées ; un seul principal', async () => {
    const e = await makeEvent(event_status.published, ago(-24), ago(-28));
    const proposals = await Promise.allSettled([
      transfers.propose(e.id, users.manager.userId, users.owner),
      transfers.propose(e.id, users.manager.userId, users.owner),
      transfers.propose(e.id, users.manager.userId, users.owner),
    ]);
    expect(proposals.filter((p) => p.status === 'fulfilled')).toHaveLength(1);
    const id = (
      await prisma.event_principal_transfer.findFirstOrThrow({
        where: { event_id: e.id, status: 'pending' },
      })
    ).id;
    const race = await Promise.allSettled([
      transfers.accept(id, users.manager),
      transfers.cancel(id, users.owner),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const t = await prisma.event_principal_transfer.findUniqueOrThrow({
      where: { id },
    });
    const principal = (await access.eventRole(e.id, users.owner.userId))!
      .principalId;
    expect(principal).toBe(
      t.status === 'accepted' ? users.manager.userId : users.owner.userId,
    );
    expect(
      await prisma.event_principal_transfer.count({
        where: { event_id: e.id, status: 'pending' },
      }),
    ).toBe(0);
  });
});
