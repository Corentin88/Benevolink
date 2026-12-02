/**
 * Lot 6c — évaluations réciproques : éligibilité (présence validée + événement `end`),
 * anciennes présences non pointées, événement annulé, auto-évaluation, association gérée, double
 * évaluation, organisateurs concurrents, plusieurs missions, révélation réciproque ou à
 * l'échéance, validation tardive, rattrapage après redémarrage et idempotence, absence de fuite
 * avant révélation, corrections de présence, réponses, contestations, modération, agrégats,
 * confidentialité, anonymisation, notifications sans doublon, karma et badges inchangés.
 * Base benevolink_test, vrais services et Prisma ; créneaux posés directement en base (passés).
 */
import { Test } from '@nestjs/testing';
import {
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  event_status,
  task_status,
  task_type,
  user_role,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AttendanceService } from 'src/attendance/attendance.service';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from './review.service';
import { ReviewQueryService } from './review-query.service';
import { reviewSummaries } from './review-summaries';
import { openActionIds } from 'src/notification/action-state';
import { ReviewModerationService } from './review-moderation.service';
import { anonymizeReviews } from './review-anonymize';
import { DAY_MS } from './review-rules';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

jest.setTimeout(180_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.6c.${SUFFIX}@test.fr`;
const H = 3_600_000;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);

type Who =
  | 'owner'
  | 'manager'
  | 'admin'
  | 'outsider'
  | 'v1'
  | 'v2'
  | 'v3'
  | 'v4';

const VOL = { punctuality: 5, communication: 4, commitment: 3 };
const ORG = { organization: 2, welcome: 3, communication: 4 };

/** Code d'erreur métier (409) ou statut HTTP d'une exception. */
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof HttpException) {
      const body = e.getResponse() as { code?: string };
      return body.code ?? e.getStatus();
    }
    throw e;
  }
  return 'OK';
};

describe('Évaluations réciproques (intégration)', () => {
  let prisma: PrismaService;
  let attendance: AttendanceService;
  let reviews: ReviewService;
  let queries: ReviewQueryService;
  let moderation: ReviewModerationService;
  let orgId: number;
  let addressId: number;
  const users: Record<Who, AuthUser> = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.6c.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { name: { startsWith: 'Asso 6c ' } },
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
    await prisma.review_window.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.badge_award.deleteMany({
      where: {
        OR: [
          { owner_type: 'volunteer', owner_id: { in: ids } },
          { owner_type: 'organization', owner_id: { in: orgIds } },
        ],
      },
    });
    await prisma.achievement_fact.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.badge_event_snapshot.deleteMany({
      where: { event_id: { in: evts } },
    });
    await prisma.badge_sync.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.karma_sync.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.karma_account.deleteMany({
      where: {
        OR: [{ user_id: { in: ids } }, { organization_id: { in: orgIds } }],
      },
    });
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.attendance_record.updateMany({
      where: { assignment: taskWhere },
      data: { correction_of_id: null },
    });
    await prisma.attendance_record.deleteMany({
      where: { assignment: taskWhere },
    });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.event_status_history.deleteMany({
      where: { event_id: { in: evts } },
    });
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

  /** Événement en cours, `tasks` tâches à un créneau passé ; affectation directe en base. */
  const scenario = async (tasks = 1) => {
    const event = await prisma.event.create({
      data: {
        name: `Événement 6c ${Math.random()}`,
        description: 'Test 6c',
        address_id: addressId,
        organization_id: orgId,
        status: event_status.in_progress,
        start: ago(30),
        end: ago(-10),
      },
    });
    const slots: { taskId: number; slotId: number }[] = [];
    for (let i = 0; i < tasks; i++) {
      const task = await prisma.task.create({
        data: {
          name: `Mission ${i + 1}`,
          description: 'Mission de test',
          status: task_status.in_progress,
          type: task_type.during,
          number_of_volunteer: 10,
          start: ago(30),
          end: ago(1),
          event_id: event.id,
          slot_task: [],
        },
      });
      const slot = await prisma.task_slot.create({
        data: { task_id: task.id, start: ago(6), end: ago(2), capacity: 20 },
      });
      slots.push({ taskId: task.id, slotId: slot.id });
    }
    const assign = async (user: AuthUser, index = 0) =>
      (
        await prisma.task_assign.create({
          data: {
            task_id: slots[index].taskId,
            slot_id: slots[index].slotId,
            user_id: user.userId,
            active_slot_id: slots[index].slotId,
            slot_task: [],
          },
        })
      ).id;
    return { eventId: event.id, slots, assign };
  };

  const point = (
    assignmentId: number,
    outcome: 'present' | 'absent',
    expectedRecordId: number | null = null,
  ) =>
    attendance.record(
      assignmentId,
      {
        outcome,
        ...(outcome === 'absent' ? { absenceStatus: 'unjustified' } : {}),
        expectedRecordId,
        ...(expectedRecordId ? { correctionReason: 'Correction' } : {}),
      } as never,
      users.owner,
    );

  /** Clôture comme `EventService.close` (transition puis ouverture des évaluations). */
  const close = async (
    eventId: number,
    status: event_status = event_status.end,
    closedAt = new Date(),
  ) => {
    await prisma.event.update({
      where: { id: eventId },
      data: { status, closed_at: closedAt },
    });
    await reviews.openForEvent(eventId);
  };

  const windowOf = (eventId: number, user: AuthUser) =>
    prisma.review_window.findUnique({
      where: {
        event_id_volunteer_id: { event_id: eventId, volunteer_id: user.userId },
      },
    });

  /** Événement clôturé avec les bénévoles présents (participation validée par le propriétaire). */
  const participated = async (people: AuthUser[], tasks = 1) => {
    const s = await scenario(tasks);
    const assignments: Record<number, number[]> = {};
    for (const u of people)
      for (let i = 0; i < tasks; i++) {
        const id = await s.assign(u, i);
        await point(id, 'present');
        (assignments[u.userId] ??= []).push(id);
      }
    await close(s.eventId);
    return { ...s, assignments };
  };

  const notifications = (user: AuthUser, kind: string) =>
    prisma.notification.findMany({
      where: { user_id: user.userId, kind: kind as never },
      select: { dedupe_key: true },
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttendanceService,
        RewardSyncService,
        KarmaService,
        BadgeService,
        ReviewService,
        ReviewQueryService,
        ReviewModerationService,
        ResourceAccessService,
        PrismaService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    attendance = moduleRef.get(AttendanceService);
    reviews = moduleRef.get(ReviewService);
    queries = moduleRef.get(ReviewQueryService);
    moderation = moduleRef.get(ReviewModerationService);
    await purge();
    const mk = async (name: string, role: user_role = user_role.volunteer) => {
      const u = await prisma.user.create({
        data: {
          mail: mailOf(name),
          password: 'x',
          role,
          email_verified_at: new Date(),
          profil: { create: { first_name: name, last_name: 'Test' } },
        },
      });
      return { userId: u.id, role, emailVerified: true } as AuthUser;
    };
    for (const name of [
      'owner',
      'manager',
      'admin',
      'outsider',
      'v1',
      'v2',
      'v3',
      'v4',
    ] as const)
      users[name] = await mk(
        name,
        name === 'admin' ? user_role.admin : user_role.volunteer,
      );
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 6c ${SUFFIX}`,
          description: 'Association de test 6c',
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

  it('éligibilité : présence validée + événement end ; échéance à 30 j ; notifications', async () => {
    const s = await scenario();
    const a = await s.assign(users.v1);
    // Événement en cours : présence validée mais aucune fenêtre
    await point(a, 'present');
    expect(await windowOf(s.eventId, users.v1)).toBeNull();
    expect(
      await codeOf(
        reviews.submitVolunteerReview(
          s.eventId,
          users.v1.userId,
          VOL,
          users.owner,
        ),
      ),
    ).toBe(404);
    const closedAt = new Date(Math.ceil(Date.now() / 1000) * 1000 + 60_000);
    await close(s.eventId, event_status.end, closedAt);
    const w = await windowOf(s.eventId, users.v1);
    expect(w).toMatchObject({ eligible: true, revealed_at: null });
    expect(w!.opened_at.getTime()).toBe(closedAt.getTime());
    expect(w!.deadline_at.getTime() - w!.opened_at.getTime()).toBe(30 * DAY_MS);
    // Rejeu : une seule fenêtre, une seule notification
    await reviews.openForEvent(s.eventId);
    await reviews.processDue();
    expect(
      await prisma.review_window.count({ where: { event_id: s.eventId } }),
    ).toBe(1);
    expect(
      (await notifications(users.v1, 'review_available')).filter(
        (n) => n.dedupe_key === `review-available:${w!.id}`,
      ),
    ).toHaveLength(1);
    for (const member of [users.owner, users.manager])
      expect(
        (await notifications(member, 'review_available')).filter(
          (n) => n.dedupe_key === `review-available-event:${s.eventId}`,
        ),
      ).toHaveLength(1);
    // « Évaluations à faire » : événement listé
    const todo = await queries.organizerToDo(users.manager);
    expect(todo.find((t) => t.eventId === s.eventId)).toMatchObject({
      totalAssigned: 1,
      feedbackMissing: 1,
      feedbackExpired: 0,
      state: 'to_do',
    });
  });

  it('notification « Évaluation disponible » : action ouverte jusqu’au dépôt de chaque partie', async () => {
    const s = await participated([users.v1]);
    const w = await windowOf(s.eventId, users.v1);
    const refs = await prisma.notification.findMany({
      where: { kind: 'review_available', resource_id: w!.id },
      select: { id: true, kind: true, resource_id: true, dedupe_key: true },
    });
    const own = refs.find((r) => r.dedupe_key.startsWith('review-available:'))!;
    const team = refs
      .filter((r) => r.dedupe_key.startsWith('review-available-event:'))
      .map((r) => r.id);
    expect(own).toBeTruthy();
    expect(team).toHaveLength(2); // propriétaire + gestionnaire
    const open = () => openActionIds(prisma, refs);
    expect(await open()).toEqual(new Set([own.id, ...team]));
    await reviews.submitOrganizationReview(s.eventId, ORG, users.v1);
    expect(await open()).toEqual(new Set(team));
    await reviews.submitVolunteerReview(
      s.eventId,
      users.v1.userId,
      VOL,
      users.owner,
    );
    expect((await open()).size).toBe(0);
  });

  it('ancienne présence non pointée et événement annulé : aucune évaluation', async () => {
    const old = await scenario();
    await old.assign(users.v2); // affectation sans pointage (avant le lot 4c)
    await close(old.eventId);
    await reviews.processDue();
    expect(await windowOf(old.eventId, users.v2)).toBeNull();
    const cancelled = await scenario();
    await point(await cancelled.assign(users.v2), 'present');
    await close(cancelled.eventId, event_status.cancelled);
    await reviews.processDue();
    expect(await windowOf(cancelled.eventId, users.v2)).toBeNull();
    expect(
      await codeOf(
        reviews.submitOrganizationReview(cancelled.eventId, ORG, users.v2),
      ),
    ).toBe(404);
  });

  it('auto-évaluation, association gérée, tiers et admin non membre refusés', async () => {
    const s = await participated([users.manager, users.v1]);
    expect(
      await codeOf(
        reviews.submitVolunteerReview(
          s.eventId,
          users.manager.userId,
          VOL,
          users.manager,
        ),
      ),
    ).toBe('SELF_REVIEW');
    expect(
      await codeOf(
        reviews.submitOrganizationReview(s.eventId, ORG, users.manager),
      ),
    ).toBe('OWN_ORGANIZATION');
    await expect(
      reviews.submitVolunteerReview(
        s.eventId,
        users.v1.userId,
        VOL,
        users.outsider,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      reviews.submitVolunteerReview(
        s.eventId,
        users.v1.userId,
        VOL,
        users.admin,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Un tiers n'a aucune fenêtre sur cet événement
    expect(
      await codeOf(
        reviews.submitOrganizationReview(s.eventId, ORG, users.outsider),
      ),
    ).toBe(404);
    // Le propriétaire peut évaluer le gestionnaire bénévole
    expect(
      await codeOf(
        reviews.submitVolunteerReview(
          s.eventId,
          users.manager.userId,
          VOL,
          users.owner,
        ),
      ),
    ).toBe('OK');
  });

  it('plusieurs missions = une évaluation ; double dépôt et organisateurs concurrents', async () => {
    const s = await participated([users.v1, users.v2], 2);
    expect(
      await prisma.review_window.count({
        where: { event_id: s.eventId, volunteer_id: users.v1.userId },
      }),
    ).toBe(1);
    const page = await queries.eventVolunteers(s.eventId, users.owner);
    const v1 = page.volunteers.find((v) => v.id === users.v1.userId)!;
    expect(v1.tasks).toHaveLength(2);
    // Filtres de la vue d'évaluation : une ligne par mission et créneau non annulés
    expect(v1.missions.length).toBeGreaterThanOrEqual(2);
    expect(v1.missions.every((m) => typeof m.taskId === 'number')).toBe(true);
    expect(v1.canSubmit).toBe(true);
    await reviews.submitVolunteerReview(
      s.eventId,
      users.v1.userId,
      VOL,
      users.owner,
    );
    expect(
      await codeOf(
        reviews.submitVolunteerReview(
          s.eventId,
          users.v1.userId,
          VOL,
          users.manager,
        ),
      ),
    ).toBe('REVIEW_ALREADY_SUBMITTED');
    const results = await Promise.all(
      [users.owner, users.manager].map((u) =>
        codeOf(
          reviews.submitVolunteerReview(s.eventId, users.v2.userId, VOL, u),
        ),
      ),
    );
    expect(results.sort()).toEqual(['OK', 'REVIEW_ALREADY_SUBMITTED']);
    expect(
      await prisma.review.count({
        where: {
          window: { event_id: s.eventId },
          direction: 'volunteer_review',
        },
      }),
    ).toBe(2);
  });

  it('révélation réciproque, aucune fuite avant, modification tracée avant seulement', async () => {
    const s = await participated([users.v3]);
    const karmaBefore = await prisma.karma_entry.count();
    const badgesBefore = await prisma.badge_award.count();
    const orgReview = await reviews.submitVolunteerReview(
      s.eventId,
      users.v3.userId,
      { ...VOL, comment: '  Très bien  ' },
      users.owner,
    );
    expect(orgReview).toMatchObject({
      status: 'pending',
      comment: 'Très bien',
    });
    // Le bénévole ne voit rien de l'avis reçu
    await expect(
      reviews.findOne(orgReview.id, users.v3),
    ).rejects.toBeInstanceOf(NotFoundException);
    const mine = await queries.mine(users.v3, {});
    expect(
      mine.items.find((i) => i.event.id === s.eventId)!.received,
    ).toBeNull();
    // Modification par un autre membre de l'équipe : versionnée et journalisée
    expect(
      await codeOf(
        reviews.update(orgReview.id, { ...VOL, version: 9 }, users.manager),
      ),
    ).toBe('STALE_REVIEW');
    expect(
      await codeOf(
        reviews.update(
          orgReview.id,
          { punctuality: 4, communication: 4, version: 1 },
          users.manager,
        ),
      ),
    ).toBe(400);
    const edited = await reviews.update(
      orgReview.id,
      { punctuality: 4, communication: 4, commitment: 4, version: 1 },
      users.manager,
    );
    expect(edited).toMatchObject({ version: 2, criteria: { punctuality: 4 } });
    // Tiers et bénévole : jamais de modification
    expect(
      await codeOf(
        reviews.update(orgReview.id, { ...VOL, version: 2 }, users.v3),
      ),
    ).toBe(404);
    // Avis du bénévole : invisible de l'équipe avant révélation… puis révélation réciproque
    const volReview = await reviews.submitOrganizationReview(
      s.eventId,
      ORG,
      users.v3,
    );
    expect(volReview.status).toBe('published');
    expect((await reviews.findOne(orgReview.id, users.v3)).status).toBe(
      'published',
    );
    expect(await reviews.findOne(volReview.id, users.owner)).toMatchObject({
      status: 'published',
      criteria: ORG,
    });
    expect(
      await codeOf(
        reviews.update(orgReview.id, { ...VOL, version: 2 }, users.owner),
      ),
    ).toBe('REVIEW_LOCKED');
    expect(
      await prisma.review_revision.count({
        where: { review_id: orgReview.id },
      }),
    ).toBe(2);
    expect(await notifications(users.v3, 'review_published')).toHaveLength(1);
    expect(
      (await notifications(users.owner, 'review_published')).filter(
        (n) => n.dedupe_key === `review-published:${volReview.id}`,
      ),
    ).toHaveLength(1);
    // Aucun effet sur le karma ni les badges
    expect(await prisma.karma_entry.count()).toBe(karmaBefore);
    expect(await prisma.badge_award.count()).toBe(badgesBefore);
  });

  it('publication à l’échéance, idempotente ; dépôt refusé après le délai', async () => {
    const s = await participated([users.v4]);
    const r = await reviews.submitOrganizationReview(s.eventId, ORG, users.v4);
    // L'équipe ne voit rien avant révélation
    await expect(reviews.findOne(r.id, users.owner)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const before = await queries.organizationReviews(orgId, undefined, {});
    expect(before.items.find((i) => i.id === r.id)).toBeUndefined();
    await prisma.review_window.updateMany({
      where: { event_id: s.eventId },
      data: { deadline_at: ago(1) },
    });
    await reviews.processDue();
    await reviews.processDue();
    expect(
      await prisma.review.findUniqueOrThrow({ where: { id: r.id } }),
    ).toMatchObject({ status: 'published' });
    const pub = await queries.organizationReviews(orgId, undefined, {});
    const item = pub.items.find((i) => i.id === r.id)!;
    expect(item).toBeDefined();
    // Aucune donnée d'identification publique
    expect(Object.keys(item).sort()).toEqual(
      [
        'comment',
        'criteria',
        'id',
        'overall',
        'publishedMonth',
        'response',
      ].sort(),
    );
    expect(
      (await notifications(users.owner, 'review_published')).filter(
        (n) => n.dedupe_key === `review-published:${r.id}`,
      ),
    ).toHaveLength(1);
    expect(
      await codeOf(
        reviews.submitVolunteerReview(
          s.eventId,
          users.v4.userId,
          VOL,
          users.owner,
        ),
      ),
    ).toBe('REVIEW_WINDOW_CLOSED');
  });

  it('validation tardive : ouverture à la validation, dans la transaction du pointage', async () => {
    const s = await scenario();
    const a = await s.assign(users.v2);
    await close(s.eventId, event_status.end, ago(24 * 5));
    expect(await windowOf(s.eventId, users.v2)).toBeNull();
    const before = Date.now();
    await point(a, 'present');
    const w = await windowOf(s.eventId, users.v2);
    expect(w!.opened_at.getTime()).toBeGreaterThanOrEqual(before - 2000);
    expect(w!.deadline_at.getTime() - w!.opened_at.getTime()).toBe(30 * DAY_MS);
  });

  it('redémarrage : fenêtre manquante créée par le passage du cycle de vie, une seule fois', async () => {
    const s = await scenario();
    const a = await s.assign(users.v1);
    await prisma.karma_event.create({
      data: {
        user_id: users.v1.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: s.slots[0].slotId,
        assignment_id: a,
        decided_by_id: users.owner.userId,
        decided_at: ago(3),
      },
    });
    // Clôture sans ouverture (serveur arrêté juste après)
    await prisma.event.update({
      where: { id: s.eventId },
      data: { status: event_status.end, closed_at: ago(2) },
    });
    await Promise.all([reviews.processDue(), reviews.processDue()]);
    await reviews.processDue();
    expect(
      await prisma.review_window.count({ where: { event_id: s.eventId } }),
    ).toBe(1);
    // Interruption prolongée (40 j) : fenêtre ouverte avec ses dates réelles, échue,
    // révélation acquise au premier passage ; aucune notification d'évaluation disponible
    const oldClose = ago(24 * 40);
    const old = await scenario();
    const c = await old.assign(users.v3);
    await prisma.karma_event.create({
      data: {
        user_id: users.v3.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: old.slots[0].slotId,
        assignment_id: c,
        decided_by_id: users.owner.userId,
        decided_at: ago(24 * 41),
      },
    });
    await prisma.event.update({
      where: { id: old.eventId },
      data: { status: event_status.end, closed_at: oldClose },
    });
    await reviews.processDue();
    const stale = (await windowOf(old.eventId, users.v3))!;
    expect(stale.opened_at.getTime()).toBe(oldClose.getTime());
    expect(stale.revealed_at).not.toBeNull();
    expect(
      (await notifications(users.v3, 'review_available')).filter(
        (n) => n.dedupe_key === `review-available:${stale.id}`,
      ),
    ).toHaveLength(0);
    // Fait validé par le bénévole lui-même : jamais éligible
    const self = await scenario();
    const b = await self.assign(users.v2);
    await prisma.karma_event.create({
      data: {
        user_id: users.v2.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: self.slots[0].slotId,
        assignment_id: b,
        decided_by_id: users.v2.userId,
      },
    });
    await close(self.eventId);
    await reviews.processDue();
    expect(await windowOf(self.eventId, users.v2)).toBeNull();
  });

  it('correction de présence : avis invalidés hors agrégats puis rétablis, délai inchangé', async () => {
    const s = await participated([users.v2]);
    const a = s.assignments[users.v2.userId][0];
    await reviews.submitVolunteerReview(
      s.eventId,
      users.v2.userId,
      VOL,
      users.owner,
    );
    await reviews.submitOrganizationReview(s.eventId, ORG, users.v2);
    const summary = async () =>
      (
        await reviewSummaries(prisma, 'volunteer_review', [users.v2.userId])
      ).get(users.v2.userId)!;
    const count = (await summary()).count;
    expect(count).toBeGreaterThan(0);
    const w0 = (await windowOf(s.eventId, users.v2))!;
    const rec = await prisma.attendance_record.findFirstOrThrow({
      where: { assignment_id: a },
      orderBy: { id: 'desc' },
    });
    await point(a, 'absent', rec.id);
    expect((await windowOf(s.eventId, users.v2))!.eligible).toBe(false);
    expect(
      await prisma.review.findMany({
        where: { window_id: w0.id },
        select: { status: true },
      }),
    ).toEqual([{ status: 'invalidated' }, { status: 'invalidated' }]);
    expect((await summary()).count).toBe(count - 1);
    const rec2 = await prisma.attendance_record.findFirstOrThrow({
      where: { assignment_id: a },
      orderBy: { id: 'desc' },
    });
    await point(a, 'present', rec2.id);
    const w1 = (await windowOf(s.eventId, users.v2))!;
    expect(w1.eligible).toBe(true);
    expect(w1.deadline_at.getTime()).toBe(w0.deadline_at.getTime());
    expect((await summary()).count).toBe(count);
  });

  it('réponses, contestations, modération et agrégats', async () => {
    const s = await participated([users.v1]);
    const orgReview = await reviews.submitVolunteerReview(
      s.eventId,
      users.v1.userId,
      { punctuality: 1, communication: 2, commitment: 3, comment: 'Retard' },
      users.owner,
    );
    // Avant révélation, l'avis n'existe pas pour son destinataire : 404 partout, aucune
    // existence ni contenu révélés (réponse, signalement, décisions, agrégat)
    expect(
      await codeOf(moderation.respond(orgReview.id, { body: 'Non' }, users.v1)),
    ).toBe(404);
    expect(
      await codeOf(
        moderation.report(
          { reviewId: orgReview.id },
          { reason: 'abusive' },
          users.v1,
        ),
      ),
    ).toBe(404);
    expect(
      await codeOf(moderation.decisionsAbout(orgReview.id, users.v1)),
    ).toBe(404);
    expect(
      (
        await queries.volunteerReviewsForEvent(
          s.eventId,
          users.v1.userId,
          users.manager,
          {},
        )
      ).items.some((i) => i.id === orgReview.id),
    ).toBe(false);
    expect(
      (
        await prisma.notification.findMany({
          where: { user_id: users.v1.userId },
        })
      )
        .map((n) => `${n.title} ${n.body}`)
        .join(' '),
    ).not.toContain('Retard');
    const volReview = await reviews.submitOrganizationReview(
      s.eventId,
      { ...ORG, comment: 'Accueil froid' },
      users.v1,
    );
    // Le destinataire répond ; l'auteur ne peut pas répondre à son propre avis
    const resp = await moderation.respond(
      orgReview.id,
      { body: 'J’avais prévenu.' },
      users.v1,
    );
    await expect(
      moderation.respond(orgReview.id, { body: 'x' }, users.owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      await codeOf(moderation.respond(orgReview.id, { body: 'v2' }, users.v1)),
    ).toBe('STALE_RESPONSE');
    await moderation.respond(
      orgReview.id,
      { body: 'v2', version: 1 },
      users.v1,
    );
    expect(
      await prisma.review_response_revision.count({
        where: { response_id: resp.id },
      }),
    ).toBe(2);
    expect(
      (await notifications(users.owner, 'review_response_received')).filter(
        (n) => n.dedupe_key === `review-response:${resp.id}`,
      ),
    ).toHaveLength(1);
    const orgResp = await moderation.respond(
      volReview.id,
      { body: 'Merci du retour.' },
      users.manager,
    );
    // Tiers : rien
    expect(
      await codeOf(
        moderation.respond(volReview.id, { body: 'x' }, users.outsider),
      ),
    ).toBe(404);

    // Contestation par le destinataire : ne masque rien, doublon refusé
    const report = await moderation.report(
      { reviewId: orgReview.id },
      { reason: 'inaccurate', explanation: 'Faux' },
      users.v1,
    );
    expect(
      await codeOf(
        moderation.report(
          { reviewId: orgReview.id },
          { reason: 'abusive' },
          users.v1,
        ),
      ),
    ).toBe('REPORT_ALREADY_OPEN');
    await expect(
      moderation.report(
        { reviewId: orgReview.id },
        { reason: 'abusive' },
        users.owner,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect((await reviews.findOne(orgReview.id, users.v1)).status).toBe(
      'published',
    );
    // L'association signale la réponse du bénévole
    const respReport = await moderation.report(
      { responseId: resp.id },
      { reason: 'abusive' },
      users.owner,
    );

    const v1Summary = async () =>
      (
        await reviewSummaries(prisma, 'volunteer_review', [users.v1.userId])
      ).get(users.v1.userId)!;
    const countBefore = (await v1Summary()).count;
    // Signalement retenu : avis masqué, hors agrégats, décision tracée et notifiée
    await moderation.decideReport(
      report.id,
      { decision: 'uphold', note: 'Propos inexacts' },
      users.admin,
    );
    expect(
      await codeOf(
        moderation.decideReport(
          report.id,
          { decision: 'reject', note: 'x' },
          users.admin,
        ),
      ),
    ).toBe('REPORT_ALREADY_DECIDED');
    expect(await reviews.findOne(orgReview.id, users.v1)).toEqual({
      id: orgReview.id,
      direction: 'volunteer_review',
      status: 'hidden',
    });
    expect((await v1Summary()).count).toBe(countBefore - 1);
    expect(await notifications(users.v1, 'review_moderation')).toHaveLength(1);
    expect(
      (await notifications(users.owner, 'review_moderation')).length,
    ).toBeGreaterThan(0);
    const decisions = await moderation.decisionsAbout(
      orgReview.id,
      users.owner,
    );
    expect(decisions).toEqual([
      expect.objectContaining({
        target: 'review',
        action: 'hide',
        reason: 'Propos inexacts',
      }),
    ]);
    // Notes jamais réécrites
    expect(
      await prisma.review.findUniqueOrThrow({ where: { id: orgReview.id } }),
    ).toMatchObject({ criterion_1: 1, criterion_2: 2, criterion_3: 3 });
    // Rétablissement par un admin
    expect(
      await codeOf(
        moderation.moderate(
          { reviewId: orgReview.id },
          { action: 'hide', reason: 'x' },
          users.admin,
        ),
      ),
    ).toBe('ALREADY_HIDDEN');
    await moderation.moderate(
      { reviewId: orgReview.id },
      { action: 'restore', reason: 'Recours accepté' },
      users.admin,
    );
    expect((await v1Summary()).count).toBe(countBefore);
    // Signalement de la réponse rejeté : réponse visible
    await moderation.decideReport(
      respReport.id,
      { decision: 'reject', note: 'Réponse mesurée' },
      users.admin,
    );
    expect(
      (
        (await reviews.findOne(orgReview.id, users.owner)) as {
          response: unknown;
        }
      ).response,
    ).toMatchObject({
      body: 'v2',
      hidden: false,
    });
    // Masquage de la réponse associative : la fiche publique l'occulte
    await moderation.moderate(
      { responseId: orgResp.id },
      { action: 'hide', reason: 'Hors sujet' },
      users.admin,
    );
    const pub = await queries.organizationReviews(orgId, undefined, {});
    expect(pub.items.find((i) => i.id === volReview.id)!.response).toEqual({
      hidden: true,
    });
    expect(
      await codeOf(
        moderation.respond(
          volReview.id,
          { body: 'x', version: 1 },
          users.owner,
        ),
      ),
    ).toBe('RESPONSE_HIDDEN');
    // Dossier admin : auteurs et journal complets
    const file = await moderation.adminReview(orgReview.id);
    expect(file.author!.id).toBe(users.owner.userId);
    expect(file.moderation.map((m) => m.action)).toEqual([
      'report_upheld',
      'hide',
      'restore',
      'report_rejected',
    ]);
    expect((await moderation.myReports(users.v1))[0]).toMatchObject({
      status: 'upheld',
      decisionNote: 'Propos inexacts',
    });
  });

  it('évaluations à faire (6d.3) : à faire, terminé, expiré ; jamais l’avis du bénévole ; auto-évaluation signalée', async () => {
    const done = await participated([users.v1]);
    const late = await participated([users.v2]);
    await reviews.submitOrganizationReview(done.eventId, ORG, users.v1);
    const state = async (eventId: number) =>
      (await queries.organizerToDo(users.owner)).find(
        (t) => t.eventId === eventId,
      );
    expect(await state(done.eventId)).toMatchObject({
      state: 'to_do',
      feedbackMissing: 1,
      awaitingReveal: 0,
    });
    await reviews.submitVolunteerReview(
      done.eventId,
      users.v1.userId,
      VOL,
      users.owner,
    );
    expect(await state(done.eventId)).toMatchObject({
      state: 'done',
      feedbackDone: 1,
      feedbackMissing: 0,
      awaitingReveal: 0,
    });
    // Délai écoulé sans évaluation : expiré, plus aucun dépôt possible
    await prisma.review_window.updateMany({
      where: { event_id: late.eventId },
      data: { deadline_at: ago(24) },
    });
    expect(await state(late.eventId)).toMatchObject({
      state: 'expired',
      feedbackExpired: 1,
      feedbackMissing: 0,
    });
    const page = await queries.eventVolunteers(late.eventId, users.owner);
    expect(page.volunteers[0]).toMatchObject({
      canSubmit: false,
      canEdit: false,
      isSelf: false,
    });
    // Au-delà de l'historique (60 j) : plus listé
    await prisma.review_window.updateMany({
      where: { event_id: late.eventId },
      data: { deadline_at: ago(24 * 61) },
    });
    expect(await state(late.eventId)).toBeUndefined();
    // Retiré des « à faire » seulement : historique intact et consultable (équipe, bénévole)
    expect(
      (await queries.eventVolunteers(late.eventId, users.owner)).volunteers,
    ).toHaveLength(1);
    expect(
      (await queries.mine(users.v2, { limit: 50 })).items.find(
        (i) => i.event.id === late.eventId,
      ),
    ).toMatchObject({ state: 'expired', canSubmit: false });
    expect(
      await prisma.review_window.count({ where: { event_id: late.eventId } }),
    ).toBe(1);
    // Aucune donnée de l'avis du bénévole sur l'association dans la liste
    expect(
      JSON.stringify(await queries.organizerToDo(users.owner)),
    ).not.toMatch(/criteria|comment|organization_review/);
    // Membre de l'équipe ayant participé (validé par le propriétaire) : fenêtre réelle,
    // éligible et ouverte ; marquée « self », dépôt refusé (scénario exercé sans condition)
    const self = await participated([users.manager]);
    const window = await windowOf(self.eventId, users.manager);
    expect(window).not.toBeNull();
    expect(window!.eligible).toBe(true);
    expect(window!.deadline_at.getTime()).toBeGreaterThan(Date.now());
    const mine = (
      await queries.eventVolunteers(self.eventId, users.manager)
    ).volunteers.find((v) => v.id === users.manager.userId);
    expect(mine).toMatchObject({
      isSelf: true,
      canSubmit: false,
      state: 'self',
    });
    expect(
      await codeOf(
        reviews.submitVolunteerReview(
          self.eventId,
          users.manager.userId,
          VOL,
          users.manager,
        ),
      ),
    ).toBe('SELF_REVIEW');
    // Le propriétaire, lui, peut évaluer le gestionnaire
    expect(
      (
        await queries.eventVolunteers(self.eventId, users.owner)
      ).volunteers.find((v) => v.id === users.manager.userId),
    ).toMatchObject({ isSelf: false, state: 'can_submit' });
  });

  it('administration (6d.4) : compteur des dossiers, filtres par type et état, moyennes après masquage', async () => {
    const s = await participated([users.v4]);
    await reviews.submitVolunteerReview(
      s.eventId,
      users.v4.userId,
      VOL,
      users.owner,
    );
    const received = await reviews.submitOrganizationReview(
      s.eventId,
      { ...ORG, comment: 'Mon téléphone : 0600000000' },
      users.v4,
    );
    const before = await moderation.openReportCounts();
    const report = await moderation.report(
      { reviewId: received.id },
      { reason: 'personal_data' },
      users.owner,
    );
    const counts = await moderation.openReportCounts();
    expect(counts.open).toBe(before.open + 1);
    expect(counts.reviews).toBe(before.reviews + 1);
    // Une contestation ne masque rien
    const summary = async () =>
      (await queries.organizationReviews(orgId, undefined, {})).summary.count;
    const published = await summary();
    expect(
      (await queries.organizationReviews(orgId, undefined, {})).items.some(
        (i) => i.id === received.id,
      ),
    ).toBe(true);
    // Filtres : type « réponse » exclut la contestation ; « tous les états » l'inclut
    const ids = async (q: object) =>
      (await moderation.listReports(q as never)).items.map((i) => i.id);
    expect(await ids({ target: 'response' })).not.toContain(report.id);
    expect(await ids({ target: 'review' })).toContain(report.id);
    // Décision motivée : retenu → avis masqué, sorti des moyennes ; note jamais réécrite
    await moderation.decideReport(
      report.id,
      { decision: 'uphold', note: 'Numéro de téléphone publié' },
      users.admin,
    );
    expect(await summary()).toBe(published - 1);
    expect(await ids({})).not.toContain(report.id);
    expect(await ids({ status: 'all' })).toContain(report.id);
    expect((await moderation.openReportCounts()).open).toBe(before.open);
    const file = await moderation.adminReview(received.id);
    expect(file).toMatchObject({ status: 'hidden', criteria: ORG });
    // Rétablissement motivé : de retour dans les moyennes
    await moderation.moderate(
      { reviewId: received.id },
      { action: 'restore', reason: 'Contenu corrigé hors plateforme' },
      users.admin,
    );
    expect(await summary()).toBe(published);
  });

  it('6e : compteur global indépendant de la pagination, états explicites, sans fuite', async () => {
    const v = users.v3;
    const count = async () => (await queries.mine(v, { limit: 1 })).toDoCount;
    const before = await count();
    // Trois participations validées par l'équipe, dont une corrigée ensuite
    const a = await participated([v]);
    const b = await participated([v]);
    const c = await scenario();
    const cId = await c.assign(v);
    const record = await point(cId, 'present');
    await close(c.eventId);
    const page = await queries.mine(v, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.toDoCount).toBe(before + 3);
    const stateOf = async (eventId: number) =>
      (await queries.mine(v, { limit: 50 })).items.find(
        (i) => i.event.id === eventId,
      )!.state;
    expect(await stateOf(a.eventId)).toBe('can_submit');
    // Dépôt : modifiable avant révélation, compteur décrémenté
    await reviews.submitOrganizationReview(a.eventId, ORG, v);
    expect(await stateOf(a.eventId)).toBe('editable');
    expect(await count()).toBe(before + 2);
    // Avis de l'équipe déposé sur b : rien n'en transparaît pour le bénévole avant révélation
    await reviews.submitVolunteerReview(b.eventId, v.userId, VOL, users.owner);
    const itemB = (await queries.mine(v, { limit: 50 })).items.find(
      (i) => i.event.id === b.eventId,
    )!;
    expect(itemB).toMatchObject({ state: 'can_submit', received: null });
    // Expiration du délai
    await prisma.review_window.updateMany({
      where: { event_id: b.eventId },
      data: { deadline_at: ago(1) },
    });
    expect(await stateOf(b.eventId)).toBe('expired');
    expect(await count()).toBe(before + 1);
    // Correction de présence : participation non retenue
    await point(cId, 'absent', record.id);
    expect(await stateOf(c.eventId)).toBe('not_eligible');
    expect(await count()).toBe(before);
    // Association gérée par le bénévole : motif explicite, jamais compté
    const own = await participated([users.manager]);
    const ownItem = (
      await queries.mine(users.manager, { limit: 50 })
    ).items.find((i) => i.event.id === own.eventId)!;
    expect(ownItem.state).toBe('own_organization');
    expect((await queries.mine(users.manager, { limit: 50 })).toDoCount).toBe(
      (await queries.mine(users.manager, { limit: 50 })).items.filter(
        (i) => i.canSubmit,
      ).length,
    );
  });

  it('6e : suivi de modération associatif paginé (curseur), contestations de l’équipe seulement', async () => {
    const s = await participated([users.v4]);
    await reviews.submitVolunteerReview(
      s.eventId,
      users.v4.userId,
      VOL,
      users.owner,
    );
    const received = await reviews.submitOrganizationReview(
      s.eventId,
      ORG,
      users.v4,
    );
    for (const who of [users.owner, users.manager])
      await moderation.report(
        { reviewId: received.id },
        { reason: 'inaccurate' },
        who,
      );
    const all = await moderation.organizationModeration(orgId, users.owner, {
      kind: 'reports',
      limit: 50,
    });
    const first = await moderation.organizationModeration(orgId, users.owner, {
      kind: 'reports',
      limit: 1,
    });
    expect(first.reports).toHaveLength(1);
    expect(first.reportsNextCursor).toBe(first.reports[0].id);
    expect(first.decisions).toEqual([]);
    const second = await moderation.organizationModeration(orgId, users.owner, {
      kind: 'reports',
      cursor: first.reportsNextCursor!,
      limit: 1,
    });
    expect(second.reports[0].id).toBeLessThan(first.reports[0].id);
    expect([...first.reports, ...second.reports].map((r) => r.id)).toEqual(
      all.reports.slice(0, 2).map((r) => r.id),
    );
    // Sans `kind` : premières pages des deux listes (compatibilité)
    const both = await moderation.organizationModeration(orgId, users.owner);
    expect(both.reports.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(both)).not.toMatch(/reporter|actor/i);
  });

  it('6e : notifications du lot 6 — destinataires, liens, déduplication, rien avant révélation', async () => {
    const v = users.v1;
    const s = await participated([v]);
    const of = (userId: number, kind: string) =>
      prisma.notification.findMany({
        where: { user_id: userId, kind: kind as never, event_id: s.eventId },
        select: { link: true, body: true, title: true },
      });
    // Évaluation disponible : bénévole → Mon engagement ; équipe → page de l'événement
    expect(await of(v.userId, 'review_available')).toEqual([
      expect.objectContaining({ link: '/mon-engagement/evaluations' }),
    ]);
    for (const m of [users.owner, users.manager])
      expect(await of(m.userId, 'review_available')).toEqual([
        expect.objectContaining({ link: `/feedback/${s.eventId}` }),
      ]);
    // Rouverture (cycle de vie rejoué) : aucune notification en double
    await reviews.openForEvent(s.eventId);
    expect(await of(users.owner.userId, 'review_available')).toHaveLength(1);
    // Dépôt d'un seul côté : aucune révélation, aucun contenu notifié
    await reviews.submitVolunteerReview(
      s.eventId,
      v.userId,
      { ...VOL, comment: 'Très ponctuel' },
      users.owner,
    );
    expect(await of(v.userId, 'review_published')).toEqual([]);
    expect(
      JSON.stringify(
        await prisma.notification.findMany({ where: { user_id: v.userId } }),
      ),
    ).not.toContain('Très ponctuel');
    // Révélation : chaque destinataire, son lien
    await reviews.submitOrganizationReview(s.eventId, ORG, v);
    expect(await of(v.userId, 'review_published')).toEqual([
      expect.objectContaining({ link: '/mon-engagement/evaluations' }),
    ]);
    for (const m of [users.owner, users.manager])
      expect(await of(m.userId, 'review_published')).toEqual([
        expect.objectContaining({
          link: `/club/${orgId}/gestion/reputation/avis`,
        }),
      ]);
  });

  it('gestion associative (6d.2) : suivi de modération cloisonné par association, sans identité', async () => {
    const s = await participated([users.v3]);
    await reviews.submitVolunteerReview(
      s.eventId,
      users.v3.userId,
      VOL,
      users.owner,
    );
    const received = await reviews.submitOrganizationReview(
      s.eventId,
      { ...ORG, comment: 'Peu d’accueil' },
      users.v3,
    );
    // Révélé (les deux parties ont déposé) : l'équipe répond puis conteste
    await moderation.respond(
      received.id,
      { body: 'Merci, noté.' },
      users.manager,
    );
    await moderation.report(
      { reviewId: received.id },
      { reason: 'inaccurate', explanation: 'Horaires respectés' },
      users.owner,
    );
    // L'auteur signale la réponse : jamais montré à l'équipe
    const page = await queries.organizationReviews(orgId, users.manager, {});
    const mine = page.items.find((i) => i.id === received.id)!;
    expect(mine.canRespond).toBe(true);
    await moderation.report(
      { responseId: (mine.response as { id: number }).id },
      { reason: 'abusive' },
      users.v3,
    );

    const follow = await moderation.organizationModeration(
      orgId,
      users.manager,
    );
    const ours = follow.reports.filter((r) => r.reviewId === received.id);
    expect(ours).toHaveLength(1);
    expect(ours[0]).toMatchObject({
      reason: 'inaccurate',
      status: 'open',
      mine: false,
    });
    expect(
      (
        await moderation.organizationModeration(orgId, users.owner)
      ).reports.find((r) => r.reviewId === received.id)!.mine,
    ).toBe(true);
    const text = JSON.stringify(follow);
    expect(text).not.toMatch(/reporter|actor|volunteer|eventId/i);
    // Aucune identité : champs exposés limités (pas de comparaison de nombres, ids faibles en CI)
    for (const r of follow.reports)
      expect(Object.keys(r).sort()).toEqual(
        [
          'createdAt',
          'decidedAt',
          'decisionNote',
          'explanation',
          'id',
          'mine',
          'reason',
          'responseId',
          'reviewId',
          'status',
        ].sort(),
      );
    for (const d of follow.decisions)
      expect(Object.keys(d).sort()).toEqual(
        ['action', 'createdAt', 'id', 'reason', 'reviewId', 'target'].sort(),
      );

    // Seconde association (propriétaire : outsider) : rien de A, accès croisé refusé
    const other = await prisma.organization.create({
      data: {
        name: `Asso 6c B ${SUFFIX}`,
        description: 'Seconde association 6d.2',
        user_id: users.outsider.userId,
        address_id: (
          await prisma.address.create({
            data: { city: 'Nancy', postal_code: '54000', country: 'France' },
          })
        ).id,
      },
    });
    expect(
      await moderation.organizationModeration(other.id, users.outsider),
    ).toEqual({
      organizationId: other.id,
      reports: [],
      decisions: [],
      reportsNextCursor: null,
      decisionsNextCursor: null,
    });
    expect(
      (await queries.organizationReviews(other.id, users.outsider, {})).items,
    ).toEqual([]);
    for (const [org, who] of [
      [other.id, users.manager],
      [other.id, users.owner],
      [orgId, users.outsider],
      [orgId, users.v3],
    ] as const)
      await expect(
        moderation.organizationModeration(org, who),
      ).rejects.toBeInstanceOf(ForbiddenException);
    // Public : réponse visible, jamais de capacité de réponse ni d'auteur
    const pub = await queries.organizationReviews(orgId, undefined, {});
    const item = pub.items.find((i) => i.id === received.id)!;
    expect(item).not.toHaveProperty('canRespond');
    expect(Object.keys(item).sort()).toEqual(
      [
        'comment',
        'criteria',
        'id',
        'overall',
        'publishedMonth',
        'response',
      ].sort(),
    );
  });

  it('agrégats : moyennes non arrondies, absence de note sans avis', async () => {
    const empty = await reviewSummaries(prisma, 'volunteer_review', [
      users.outsider.userId,
    ]);
    expect(empty.get(users.outsider.userId)).toEqual({
      count: 0,
      overall: null,
      criteria: { punctuality: null, communication: null, commitment: null },
    });
    const org = await queries.organizationReviews(orgId, undefined, {});
    const published = await prisma.review.findMany({
      where: {
        direction: 'organization_review',
        organization_id: orgId,
        status: 'published',
      },
    });
    expect(org.summary.count).toBe(published.length);
    const mean = (k: 'criterion_1' | 'criterion_2' | 'criterion_3') =>
      published.reduce((s, r) => s + r[k], 0) / published.length;
    expect(org.summary.criteria.organization).toBeCloseTo(
      mean('criterion_1'),
      6,
    );
    expect(org.summary.overall).toBeCloseTo(
      (mean('criterion_1') + mean('criterion_2') + mean('criterion_3')) / 3,
      6,
    );
  });

  it('confidentialité : évaluations bénévoles réservées au contexte de candidature', async () => {
    const s = await scenario();
    await s.assign(users.v1);
    const seen = await queries.volunteerReviewsForEvent(
      s.eventId,
      users.v1.userId,
      users.manager,
      {},
    );
    expect(seen.summary.count).toBeGreaterThan(0);
    for (const item of seen.items) {
      expect(item).not.toHaveProperty('author');
      expect(item).not.toHaveProperty('event');
    }
    await expect(
      queries.volunteerReviewsForEvent(
        s.eventId,
        users.v1.userId,
        users.outsider,
        {},
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Bénévole sans lien avec l'événement : introuvable
    await expect(
      queries.volunteerReviewsForEvent(
        s.eventId,
        users.v4.userId,
        users.manager,
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('anonymisation : avis reçus supprimés, avis donnés conservés sans auteur', async () => {
    const s = await participated([users.v4]);
    const received = await reviews.submitVolunteerReview(
      s.eventId,
      users.v4.userId,
      VOL,
      users.owner,
    );
    const given = await reviews.submitOrganizationReview(
      s.eventId,
      ORG,
      users.v4,
    );
    await moderation.report(
      {
        responseId: (
          await moderation.respond(given.id, { body: 'Merci' }, users.owner)
        ).id,
      },
      { reason: 'other', explanation: 'Détail' },
      users.v4,
    );
    await prisma.$transaction((tx) => anonymizeReviews(tx, users.v4.userId));
    expect(
      await prisma.review.findUnique({ where: { id: received.id } }),
    ).toBeNull();
    expect(
      await prisma.review.findUniqueOrThrow({ where: { id: given.id } }),
    ).toMatchObject({
      author_id: null,
      volunteer_id: null,
      status: 'published',
    });
    expect(
      await prisma.review_revision.count({
        where: { author_id: users.v4.userId },
      }),
    ).toBe(0);
    expect(
      await prisma.review_report.findFirstOrThrow({
        where: { review_id: given.id },
      }),
    ).toMatchObject({
      reporter_id: null,
      explanation: null,
      open_key: null,
      status: 'open',
    });
    // Versions intermédiaires de son avis supprimées ; avis, réponse et historique associatif
    // conservés sans identité
    expect(
      await prisma.review_revision.count({ where: { review_id: given.id } }),
    ).toBe(0);
    expect(
      await prisma.review_response.findUniqueOrThrow({
        where: { review_id: given.id },
      }),
    ).toMatchObject({ author_id: users.owner.userId, body: 'Merci' });
    expect(
      await prisma.review.count({
        where: {
          OR: [
            { volunteer_id: users.v4.userId },
            { author_id: users.v4.userId },
          ],
        },
      }),
    ).toBe(0);
    expect(
      await prisma.review_window.count({
        where: { volunteer_id: users.v4.userId },
      }),
    ).toBe(0);
  });
});
