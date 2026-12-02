/**
 * Lot 6b — moteur de badges : paliers aux seuils exacts, une progression par événement et
 * catégorie, durée sans effet, faits non validés, karma au plafond, événement annulé, correction
 * de présence, classification figée (reclassement, archivage), badges associatifs, bénévoles
 * distincts, idempotence et concurrence, reprise après interruption, initialisation silencieuse,
 * permissions, notifications sans doublon, anonymisation.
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
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AttendanceService } from 'src/attendance/attendance.service';
import { KarmaService } from 'src/karma/karma.service';
import { readCommitted } from 'src/utils/transactions';
import { BadgeService } from './badge.service';
import { ReputationQueryService } from './reputation-query.service';
import { relevantExperience, volunteerHighlights } from './badge-presentation';
import { ReviewService } from 'src/review/review.service';
import { BadgeAdminService } from './badge-admin.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { HttpException } from '@nestjs/common';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';

jest.setTimeout(180_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.6b.${SUFFIX}@test.fr`;
const H = 3_600_000;
const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);
const CAT = {
  service: `Service 6b ${SUFFIX}`,
  accueil: `Accueil 6b ${SUFFIX}`,
  montage: `Montage 6b ${SUFFIX}`,
};
const DOM = {
  social: `Social 6b ${SUFFIX}`,
  sport: `Sport 6b ${SUFFIX}`,
};
const CROWD = Array.from({ length: 10 }, (_, i) => `c${i}`);

type Who = 'owner' | 'manager' | 'admin' | 'outsider' | 'v1' | 'v2' | 'heir';

interface TaskSpec {
  categories: string[];
  /** Créneaux [début, fin] en heures écoulées */
  slots?: [number, number][];
}

describe('Moteur de badges (intégration)', () => {
  let prisma: PrismaService;
  let attendance: AttendanceService;
  let karma: KarmaService;
  let badges: BadgeService;
  let reputation: ReputationQueryService;
  let badgeAdmin: BadgeAdminService;
  let categoriesAdmin: SkillCategoryService;
  let orgId: number;
  let addressId: number;
  const users: Record<Who, AuthUser> = {} as never;
  const crowd: AuthUser[] = [];
  const all = () => [...Object.values(users), ...crowd];
  /**
   * C2 : identifiants EXACTS des définitions créées par les appels de CETTE suite (catalogue,
   * initialisation, administration) : différence avant / après chaque appel suivi. Jamais de
   * nettoyage fondé sur un relevé du plus grand identifiant (un autre processus peut en créer).
   */
  const createdDefinitions = new Set<number>();
  const definitionIds = async () =>
    new Set(
      (await prisma.badge_definition.findMany({ select: { id: true } })).map(
        (d) => d.id,
      ),
    );
  /** Suit les définitions créées par une méthode de service (appels internes compris). */
  const trackDefinitions = <T extends object>(
    service: T,
    method: keyof T & string,
  ) => {
    const record = service as Record<string, unknown>;
    const original = record[method] as (...args: unknown[]) => Promise<unknown>;
    record[method] = async function (this: unknown, ...args: unknown[]) {
      const before = await definitionIds();
      try {
        return await original.apply(this, args);
      } finally {
        for (const id of await definitionIds())
          if (!before.has(id)) createdDefinitions.add(id);
      }
    };
  };

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.6b.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { name: { startsWith: 'Asso 6b ' } },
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
    await prisma.user_apply_task.deleteMany({ where: taskWhere });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task_skill.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: evts } } });
    await prisma.event_domain.deleteMany({ where: { event_id: { in: evts } } });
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
    await prisma.skill_has_category.deleteMany({
      where: { skill_name: { contains: ' 6b ' } },
    });
    await prisma.skill.deleteMany({ where: { name: { contains: ' 6b ' } } });
    await prisma.skill_category.deleteMany({
      where: { name: { contains: ' 6b ' } },
    });
    await prisma.domain.deleteMany({ where: { name: { contains: ' 6b ' } } });
    // Définitions créées par CETTE suite seulement : identifiants exacts suivis, ou référence
    // propre à la suite (« 6b »). Attributions : celles des comptes et associations de la suite
    // (supprimées plus haut) ; une définition portant encore l'attribution d'un AUTRE
    // bénéficiaire (autre processus) est conservée avec elle.
    await prisma.badge_definition.deleteMany({
      where: {
        OR: [
          { id: { in: [...createdDefinitions] } },
          { ref_key: { contains: ' 6b ' } },
        ],
        awards: { none: {} },
      },
    });
  };

  /**
   * Compétence recherchée « leurre » reliée à la catégorie Montage : la catégorie de mission
   * (`task_skill_category`) est la seule source des badges, jamais les compétences.
   */
  const DECOY = `Skill decoy 6b ${SUFFIX}`;

  /**
   * Événement en cours avec ses domaines, des tâches (compétences → catégories) et des créneaux
   * passés ; chaque participant est affecté à chaque créneau.
   */
  const scenario = async (
    tasks: TaskSpec[],
    domains: string[] = [],
    organizationId = orgId,
  ) => {
    const event = await prisma.event.create({
      data: {
        name: `Événement 6b ${Math.random()}`,
        description: 'Test 6b',
        address_id: addressId,
        organization_id: organizationId,
        status: event_status.in_progress,
        start: ago(30),
        end: ago(-10),
        event_domain: { create: domains.map((d) => ({ domain_name: d })) },
      },
    });
    const created: { taskId: number; slotIds: number[] }[] = [];
    for (const spec of tasks) {
      const task = await prisma.task.create({
        data: {
          name: 'Mission',
          description: 'Mission de test',
          status: task_status.in_progress,
          type: task_type.during,
          number_of_volunteer: 10,
          start: ago(30),
          end: ago(1),
          event_id: event.id,
          slot_task: [],
          task_skill: { create: [{ skill_name: DECOY }] },
          task_skill_category: {
            create: spec.categories.map((c) => ({ skill_CATEGORY_NAME: c })),
          },
        },
      });
      const slotIds: number[] = [];
      for (const [s, e] of spec.slots ?? [[6, 2]])
        slotIds.push(
          (
            await prisma.task_slot.create({
              data: {
                task_id: task.id,
                start: ago(s),
                end: ago(e),
                capacity: 20,
              },
            })
          ).id,
        );
      created.push({ taskId: task.id, slotIds });
    }
    const assign = (taskIndex: number, slotIndex: number, user: AuthUser) =>
      prisma.task_assign.create({
        data: {
          task_id: created[taskIndex].taskId,
          slot_id: created[taskIndex].slotIds[slotIndex],
          user_id: user.userId,
          active_slot_id: created[taskIndex].slotIds[slotIndex],
          slot_task: [],
        },
      });
    return { eventId: event.id, tasks: created, assign };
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

  /** Participation validée d'un bénévole à un événement (une tâche, un créneau). */
  const participate = async (
    user: AuthUser | AuthUser[],
    categories: string[] = [],
    domains: string[] = [],
  ) => {
    const s = await scenario([{ categories }], domains);
    for (const u of Array.isArray(user) ? user : [user])
      await present((await s.assign(0, 0, u)).id);
    return s;
  };

  /**
   * Participations déjà validées par l'équipe (faits du lot 4 posés en base, sans passer par
   * le pointage) : pour les scénarios associatifs à nombreux bénévoles.
   */
  const validated = async (people: AuthUser[], domains: string[] = []) => {
    const s = await scenario([{ categories: [] }], domains);
    for (const u of people) {
      const a = await s.assign(0, 0, u);
      await prisma.karma_event.create({
        data: {
          user_id: u.userId,
          kind: 'participation',
          status: 'confirmed',
          slot_id: s.tasks[0].slotIds[0],
          assignment_id: a.id,
          decided_by_id: users.owner.userId,
        },
      });
    }
    return s;
  };

  /** Clôture comme `EventService.close` : demande dans la transaction, puis traitement. */
  const closeEvent = async (
    eventId: number,
    status: event_status = event_status.end,
    process = true,
  ) => {
    await readCommitted(prisma, async (tx) => {
      await tx.event.update({
        where: { id: eventId },
        data: { status, closed_at: new Date() },
      });
      await karma.requestOrganizationSync(tx, eventId);
    });
    if (process) await badges.processEventSync(eventId);
  };

  const codesOf = async (type: 'volunteer' | 'organization', id: number) =>
    (
      await prisma.badge_award.findMany({
        where: { owner_type: type, owner_id: id, active: true },
        select: { definition: { select: { code: true } } },
      })
    )
      .map((a) => a.definition.code)
      .sort();
  const has = async (user: AuthUser, code: string) =>
    (await codesOf('volunteer', user.userId)).includes(code);
  const badgeNotifications = (userId: number) =>
    prisma.notification.findMany({
      where: { user_id: userId, kind: 'badge_awarded' },
      orderBy: { id: 'asc' },
    });
  const catCode = (cat: string, tier: string) =>
    `volunteer.category:${cat}:${tier}`;
  const domCode = (dom: string, tier: string) =>
    `volunteer.domain:${dom}:${tier}`;

  /** Chaque test part d'un état vierge pour les comptes de test. */
  const reset = async () => {
    const ids = all().map((u) => u.userId);
    await prisma.badge_award.deleteMany({
      where: {
        OR: [
          { owner_type: 'volunteer', owner_id: { in: ids } },
          { owner_type: 'organization', owner_id: orgId },
        ],
      },
    });
    await prisma.achievement_fact.deleteMany({
      where: {
        OR: [
          { owner_type: 'volunteer', owner_id: { in: ids } },
          { owner_type: 'organization', owner_id: orgId },
        ],
      },
    });
    await prisma.karma_account.deleteMany({
      where: { OR: [{ user_id: { in: ids } }, { organization_id: orgId }] },
    });
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.notification.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.badge_definition.updateMany({
      where: { status: 'archived' },
      data: { status: 'active', archived_at: null },
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttendanceService,
        RewardSyncService,
        KarmaService,
        BadgeService,
        ReputationQueryService,
        BadgeAdminService,
        SkillCategoryService,
        ReviewService,
        ResourceAccessService,
        PrismaService,
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    badgeAdmin = moduleRef.get(BadgeAdminService);
    categoriesAdmin = moduleRef.get(SkillCategoryService);
    attendance = moduleRef.get(AttendanceService);
    karma = moduleRef.get(KarmaService);
    badges = moduleRef.get(BadgeService);
    reputation = moduleRef.get(ReputationQueryService);
    trackDefinitions(badges, 'ensureCatalog');
    trackDefinitions(badges, 'initialize');
    trackDefinitions(badgeAdmin, 'create');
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
      'heir',
    ] as const)
      users[name] = await mk(
        name,
        name === 'admin' ? user_role.admin : user_role.volunteer,
      );
    for (const c of CROWD) crowd.push(await mk(c));
    addressId = (
      await prisma.address.create({
        data: { city: 'Metz', postal_code: '57000', country: 'France' },
      })
    ).id;
    orgId = (
      await prisma.organization.create({
        data: {
          name: `Asso 6b ${SUFFIX}`,
          description: 'Association de test 6b',
          user_id: users.owner.userId,
          address_id: addressId,
        },
      })
    ).id;
    await prisma.organization_manager.create({
      data: { organization_id: orgId, user_id: users.manager.userId },
    });
    for (const c of Object.values(CAT))
      await prisma.skill_category.create({ data: { name: c } });
    await prisma.skill.create({
      data: {
        name: DECOY,
        status: 'approved',
        skill_has_category: { create: { skill_Category_name: CAT.montage } },
      },
    });
    for (const d of Object.values(DOM))
      await prisma.domain.create({ data: { name: d } });
    await badges.ensureCatalog();
  });

  beforeEach(() => reset());

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  it('catalogue : badges généraux, paliers par catégorie et par domaine, identifiants stables', async () => {
    const catalog = await reputation.catalog();
    const codes = catalog.map((d) => d.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'volunteer.events.1',
        'volunteer.events.100',
        'volunteer.replacements.10',
        'volunteer.categories.3',
        'volunteer.domains.5',
        'volunteer.organizations.5',
        'organization.events.1',
        'organization.volunteers.100',
        'organization.mobilization.gold',
        catCode(CAT.service, 'bronze'),
        domCode(DOM.social, 'gold'),
        `organization.domain:${DOM.sport}:silver`,
      ]),
    );
    expect(
      catalog
        .filter((d) => d.refKey === CAT.service)
        .map((d) => [d.tier, d.threshold]),
    ).toEqual([
      ['bronze', 3],
      ['silver', 10],
      ['gold', 25],
    ]);
    // Idempotent : rien de plus au second passage
    expect(await badges.ensureCatalog()).toBe(0);
  });

  it('paliers Bronze / Argent / Or aux seuils exacts, badges généraux, une notification par badge', async () => {
    const v = users.v1;
    const expectAt: Record<number, string[]> = {
      1: ['volunteer.events.1'],
      3: [catCode(CAT.service, 'bronze'), domCode(DOM.social, 'bronze')],
      5: ['volunteer.events.5'],
      10: [
        catCode(CAT.service, 'silver'),
        domCode(DOM.social, 'silver'),
        'volunteer.events.10',
      ],
      25: [
        catCode(CAT.service, 'gold'),
        domCode(DOM.social, 'gold'),
        'volunteer.events.25',
      ],
    };
    // Participations réelles autour des seuils ; entre deux, faits historiques posés en base
    // (même forme que ceux du moteur) pour garder un temps d'exécution raisonnable
    const real = new Set([1, 2, 3, 4, 5, 9, 10, 24, 25]);
    const seed = (n: number) =>
      prisma.achievement_fact.createMany({
        data: (
          [
            ['participation', ''],
            ['category', CAT.service],
            ['domain', DOM.social],
            ['organization', String(orgId)],
          ] as const
        ).map(([kind, ref]) => ({
          owner_type: 'volunteer' as const,
          owner_id: v.userId,
          kind,
          ref,
          event_id: -n,
        })),
      });
    let previous: string[] = [];
    for (let n = 1; n <= 25; n++) {
      if (real.has(n)) await participate(v, [CAT.service], [DOM.social]);
      else await seed(n);
      const codes = await codesOf('volunteer', v.userId);
      const fresh = codes.filter((c) => !previous.includes(c)).sort();
      expect([n, fresh]).toEqual([n, (expectAt[n] ?? []).sort()]);
      previous = codes;
    }
    const notes = await badgeNotifications(v.userId);
    expect(notes).toHaveLength(previous.length);
    expect(new Set(notes.map((n) => n.dedupe_key)).size).toBe(notes.length);
    expect(notes[0]).toMatchObject({
      title: 'Nouveau badge : Premier pas',
      link: '/mon-engagement/badges',
      event_id: null,
    });
    // Information interne seule : jamais d'e-mail
    expect(
      await prisma.email_outbox.count({
        where: { notification_id: { in: notes.map((n) => n.id) } },
      }),
    ).toBe(0);
    // Progression : meilleur palier et suivant
    const { progress } = await reputation.mine(v);
    const service = progress.find(
      (t) => t.family === 'volunteer_category' && t.refKey === CAT.service,
    )!;
    expect(service).toMatchObject({
      current: 25,
      best: { tier: 'gold' },
      next: null,
    });
    const events = progress.find(
      (t) => t.family === 'volunteer_general' && t.criterion === 'events',
    )!;
    expect(events).toMatchObject({
      current: 25,
      best: { code: 'volunteer.events.25' },
      next: { code: 'volunteer.events.50', remaining: 25 },
    });
  });

  it('même catégorie sur plusieurs créneaux / tâches : une seule progression ; catégories différentes : chacune ; durée sans effet', async () => {
    const v = users.v1;
    // Deux tâches Service (créneaux de 1 h et de 10 h) + une tâche Accueil dans le même événement
    const s = await scenario(
      [
        {
          categories: [CAT.service],
          slots: [
            [12, 11],
            [24, 14],
          ],
        },
        { categories: [CAT.service] },
        { categories: [CAT.accueil] },
      ],
      [DOM.social, DOM.sport],
    );
    await present((await s.assign(0, 0, v)).id);
    await present((await s.assign(0, 1, v)).id);
    await present((await s.assign(1, 0, v)).id);
    await present((await s.assign(2, 0, v)).id);
    const facts = await prisma.achievement_fact.findMany({
      where: { owner_type: 'volunteer', owner_id: v.userId, active: true },
      select: { kind: true, ref: true },
    });
    const of = (kind: string) =>
      facts
        .filter((f) => f.kind === kind)
        .map((f) => f.ref)
        .sort();
    expect(of('participation')).toEqual(['']);
    expect(of('category')).toEqual([CAT.accueil, CAT.service].sort());
    expect(of('domain')).toEqual([DOM.social, DOM.sport].sort());
    expect(of('organization')).toEqual([String(orgId)]);
    const { progress } = await reputation.mine(v);
    const cur = (ref: string) =>
      progress.find(
        (t) => t.refKey === ref && t.family === 'volunteer_category',
      )!.current;
    expect([cur(CAT.service), cur(CAT.accueil), cur(CAT.montage)]).toEqual([
      1, 1, 0,
    ]);
    // Polyvalent : 3 catégories distinctes (troisième dans un autre événement)
    expect(await has(v, 'volunteer.categories.3')).toBe(false);
    await participate(v, [CAT.montage]);
    expect(await has(v, 'volunteer.categories.3')).toBe(true);
  });

  it('faits non validés (inscription, absence, auto-validation) : aucun badge ; karma au plafond : badge quand même', async () => {
    const v = users.v1;
    // Affectation sans pointage + candidature : rien
    const s = await scenario([{ categories: [CAT.service] }]);
    await s.assign(0, 0, v);
    await prisma.user_apply_task.create({
      data: {
        task_id: s.tasks[0].taskId,
        user_id: v.userId,
        slot_id: s.tasks[0].slotIds[0],
        state: 'in_progress',
        slot_task: [],
      },
    });
    // Absence (à examiner) : rien
    const s2 = await scenario([{ categories: [CAT.service] }]);
    await absent((await s2.assign(0, 0, v)).id, 'pending');
    // Participation « validée » par le bénévole lui-même (historique incohérent) : ignorée
    const s3 = await scenario([{ categories: [CAT.service] }]);
    const a3 = await s3.assign(0, 0, v);
    await prisma.karma_event.create({
      data: {
        user_id: v.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: s3.tasks[0].slotIds[0],
        assignment_id: a3.id,
        decided_by_id: v.userId,
      },
    });
    for (const e of [s.eventId, s2.eventId, s3.eventId])
      await readCommitted(prisma, (tx) =>
        badges.reconcileVolunteerEvent(tx, v.userId, e),
      );
    expect(await codesOf('volunteer', v.userId)).toEqual([]);
    expect(
      await prisma.achievement_fact.count({
        where: { owner_type: 'volunteer', owner_id: v.userId, active: true },
      }),
    ).toBe(0);

    // Karma déjà au plafond (200) : la participation compte pour les badges
    const account = await prisma.karma_account.create({
      data: { user_id: users.v2.userId, balance: 200 },
    });
    await prisma.karma_entry.create({
      data: {
        account_id: account.id,
        origin: 'participation',
        subject_id: -users.v2.userId,
        seq: 1,
        operation: 'grant',
        amount: 100,
        applied: 100,
        balance_after: 200,
        scale_version: 1,
      },
    });
    await participate(users.v2);
    expect((await karma.mine(users.v2)).balance).toBe(200);
    expect(await has(users.v2, 'volunteer.events.1')).toBe(true);
  });

  it('correction de présence : badge retiré puis rendu, notification unique ; pénalité de karma sans effet sur les badges', async () => {
    const v = users.v1;
    const s = await scenario([{ categories: [CAT.service] }], [DOM.social]);
    const a = await s.assign(0, 0, v);
    const first = await present(a.id);
    expect(await has(v, 'volunteer.events.1')).toBe(true);
    const corrected = await absent(a.id, 'unjustified', first.id);
    expect(await has(v, 'volunteer.events.1')).toBe(false);
    expect(
      await prisma.achievement_fact.count({
        where: { owner_type: 'volunteer', owner_id: v.userId, active: true },
      }),
    ).toBe(0);
    await present(a.id, corrected.id);
    expect(await has(v, 'volunteer.events.1')).toBe(true);
    const award = await prisma.badge_award.findFirstOrThrow({
      where: {
        owner_type: 'volunteer',
        owner_id: v.userId,
        definition: { code: 'volunteer.events.1' },
      },
      include: { log: { orderBy: { id: 'asc' } } },
    });
    expect(award.log.map((l) => l.action)).toEqual([
      'grant',
      'revoke',
      'grant',
    ]);
    expect(await badgeNotifications(v.userId)).toHaveLength(1);

    // Absence injustifiée sur un autre événement : pénalité de karma, badge conservé
    const other = await scenario([{ categories: [] }]);
    await absent((await other.assign(0, 0, v)).id, 'unjustified');
    expect((await karma.mine(v)).balance).toBe(95);
    expect(await has(v, 'volunteer.events.1')).toBe(true);
  });

  it('badge archivé : acquis conservé, mais retiré si une correction de présence invalide les faits', async () => {
    const v = users.v1;
    const s = await scenario([{ categories: [] }]);
    const a = await s.assign(0, 0, v);
    const first = await present(a.id);
    await prisma.badge_definition.update({
      where: { code: 'volunteer.events.1' },
      data: { status: 'archived', archived_at: new Date() },
    });
    expect(await has(v, 'volunteer.events.1')).toBe(true);
    const corrected = await absent(a.id, 'justified', first.id);
    expect(await has(v, 'volunteer.events.1')).toBe(false);
    // Rétabli : plus de nouvelle attribution pour un badge archivé
    await present(a.id, corrected.id);
    expect(await has(v, 'volunteer.events.1')).toBe(false);
  });

  it('remplacements tardifs effectués : « À la rescousse », jamais sans participation', async () => {
    const v = users.v1;
    const s = await scenario([{ categories: [] }]);
    const a = await s.assign(0, 0, v);
    await prisma.karma_event.create({
      data: {
        user_id: v.userId,
        kind: 'late_replacement',
        status: 'pending',
        slot_id: s.tasks[0].slotIds[0],
        assignment_id: a.id,
      },
    });
    const rec = await absent(a.id, 'justified');
    expect(await has(v, 'volunteer.replacements.1')).toBe(false);
    await present(a.id, rec.id);
    expect(await has(v, 'volunteer.replacements.1')).toBe(true);
  });

  it('classification figée à la clôture : reclassement, ajout de domaine, archivage de catégorie sans effet rétroactif', async () => {
    const v = users.v1;
    const s = await participate(v, [CAT.service], [DOM.social]);
    await closeEvent(s.eventId);
    const snap = await prisma.badge_event_snapshot.findUniqueOrThrow({
      where: { event_id: s.eventId },
    });
    expect(snap.domains).toEqual([DOM.social]);
    // Classification modifiée ensuite en base : mission reclassée, domaine ajouté
    await prisma.task_skill_category.deleteMany({
      where: { task_id: s.tasks[0].taskId },
    });
    await prisma.task_skill_category.create({
      data: { task_id: s.tasks[0].taskId, skill_CATEGORY_NAME: CAT.montage },
    });
    await prisma.event_domain.create({
      data: { event_id: s.eventId, domain_name: DOM.sport },
    });
    {
      await readCommitted(prisma, (tx) =>
        badges.reconcileVolunteerEvent(tx, v.userId, s.eventId),
      );
      await readCommitted(prisma, (tx) =>
        karma.requestOrganizationSync(tx, s.eventId),
      );
      await badges.processEventSync(s.eventId);
      const refs = (
        await prisma.achievement_fact.findMany({
          where: { owner_type: 'volunteer', owner_id: v.userId, active: true },
          select: { kind: true, ref: true },
        })
      )
        .filter((f) => f.kind === 'category' || f.kind === 'domain')
        .map((f) => f.ref)
        .sort();
      // Réalisation historique conservée, aucun gain par reclassement
      expect(refs).toEqual([CAT.service, DOM.social].sort());
      expect(
        await prisma.achievement_fact.count({
          where: {
            owner_type: 'organization',
            owner_id: orgId,
            kind: 'realized_domain',
            active: true,
          },
        }),
      ).toBe(1);
    }

    // Badge archivé : attribution acquise conservée, plus de nouvelle attribution
    await prisma.badge_definition.update({
      where: { code: 'volunteer.events.1' },
      data: { status: 'archived', archived_at: new Date() },
    });
    await participate(users.v2);
    expect(await has(users.v2, 'volunteer.events.1')).toBe(false);
    expect(await has(v, 'volunteer.events.1')).toBe(true);
    const mine = await reputation.mine(v);
    expect(
      mine.earned.find((b) => b.code === 'volunteer.events.1'),
    ).toMatchObject({
      archived: true,
    });
    expect(
      mine.progress.some((t) => t.best?.code === 'volunteer.events.1'),
    ).toBe(false);
  });

  it('association : événement réalisé seulement s’il est clôturé avec une participation validée ; annulé, publié : rien', async () => {
    // Publié / en cours avec participation : pas réalisé
    const s = await participate(users.v1, [], [DOM.social]);
    await readCommitted(prisma, (tx) =>
      karma.requestOrganizationSync(tx, s.eventId),
    );
    await badges.processEventSync(s.eventId);
    expect(await codesOf('organization', orgId)).toEqual([]);
    // Annulé (créneau terminé, mission validée) : jamais réalisé pour l'association
    const cancelled = await participate(users.v1, [], [DOM.social]);
    await closeEvent(cancelled.eventId, event_status.cancelled);
    expect(await codesOf('organization', orgId)).toEqual([]);
    // … mais la mission du bénévole reste une réalisation (décision 6b, comme 3d)
    expect(
      await prisma.achievement_fact.count({
        where: {
          owner_type: 'volunteer',
          owner_id: users.v1.userId,
          kind: 'participation',
          active: true,
        },
      }),
    ).toBe(2);
    // Clôturé sans participation : rien
    const empty = await scenario([{ categories: [] }], [DOM.social]);
    await closeEvent(empty.eventId);
    expect(await codesOf('organization', orgId)).toEqual([]);
    // Clôturé avec participation validée : Premier événement, notifié à l'équipe une fois
    await closeEvent(s.eventId);
    expect(await codesOf('organization', orgId)).toEqual([
      'organization.events.1',
    ]);
    await badges.processEventSync(s.eventId);
    for (const u of [users.owner, users.manager]) {
      const notes = await badgeNotifications(u.userId);
      expect(notes).toHaveLength(1);
      expect(notes[0].link).toBe(`/club/${orgId}/gestion/reputation/badges`);
    }
    expect(await badgeNotifications(users.outsider.userId)).toHaveLength(0);
  });

  it('association : bénévoles distincts (mobilisation Bronze à 10), domaines réalisés, transfert de propriété sans effet', async () => {
    const e1 = await validated(crowd.slice(0, 6), [DOM.sport]);
    await closeEvent(e1.eventId);
    // Mêmes bénévoles + 3 nouveaux : 9 distincts
    const e2 = await validated(crowd.slice(3, 9), [DOM.sport]);
    await closeEvent(e2.eventId);
    const prog = async () =>
      (await reputation.organizationBadges(orgId, users.owner)).progress!;
    let mob = (await prog()).find(
      (t) => t.family === 'organization_mobilization',
    )!;
    expect(mob).toMatchObject({
      current: 9,
      best: null,
      next: { tier: 'bronze', remaining: 1 },
    });
    const e3 = await validated([crowd[9], crowd[0]], [DOM.sport]);
    await closeEvent(e3.eventId);
    mob = (await prog()).find((t) => t.family === 'organization_mobilization')!;
    expect(mob).toMatchObject({ current: 10, best: { tier: 'bronze' } });
    expect(await codesOf('organization', orgId)).toEqual(
      [
        'organization.events.1',
        'organization.mobilization.bronze',
        `organization.domain:${DOM.sport}:bronze`,
      ].sort(),
    );
    // Transfert de propriété : badges inchangés
    await prisma.organization.update({
      where: { id: orgId },
      data: { user_id: users.heir.userId },
    });
    try {
      await readCommitted(prisma, (tx) =>
        karma.requestOrganizationSync(tx, e3.eventId),
      );
      await badges.processEventSync(e3.eventId);
      expect(await codesOf('organization', orgId)).toHaveLength(3);
    } finally {
      await prisma.organization.update({
        where: { id: orgId },
        data: { user_id: users.owner.userId },
      });
    }
  });

  it('idempotence et concurrence : réconciliations et traitements parallèles, une seule attribution', async () => {
    const v = users.v1;
    const s = await scenario([{ categories: [CAT.service] }]);
    const a = await s.assign(0, 0, v);
    await prisma.karma_event.create({
      data: {
        user_id: v.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: s.tasks[0].slotIds[0],
        assignment_id: a.id,
        decided_by_id: users.owner.userId,
      },
    });
    await prisma.event.update({
      where: { id: s.eventId },
      data: { status: event_status.end },
    });
    await Promise.all(
      Array.from({ length: 6 }, () =>
        readCommitted(prisma, (tx) =>
          badges.reconcileVolunteerEvent(tx, v.userId, s.eventId),
        ),
      ),
    );
    await readCommitted(prisma, (tx) =>
      karma.requestOrganizationSync(tx, s.eventId),
    );
    await Promise.all(
      Array.from({ length: 4 }, () => badges.processEventSync(s.eventId)),
    );
    const awards = await prisma.badge_award.findMany({
      where: {
        OR: [
          { owner_type: 'volunteer', owner_id: v.userId },
          { owner_type: 'organization', owner_id: orgId },
        ],
      },
      include: { log: true },
    });
    expect(awards.map((x) => x.log.length)).toEqual(awards.map(() => 1));
    expect(await badgeNotifications(v.userId)).toHaveLength(1);
    expect(await badgeNotifications(users.owner.userId)).toHaveLength(1);
    expect(
      await prisma.achievement_fact.count({
        where: {
          owner_type: 'volunteer',
          owner_id: v.userId,
          kind: 'participation',
        },
      }),
    ).toBe(1);
  });

  it('reprise après interruption : demande persistante, échec différé puis traitement', async () => {
    const s = await participate(users.v1);
    await closeEvent(s.eventId, event_status.end, false);
    expect(await codesOf('organization', orgId)).toEqual([]);
    const now = new Date();
    const spy = jest
      .spyOn(
        badges as unknown as {
          reconcileOrganizationEventTx: () => Promise<never>;
        },
        'reconcileOrganizationEventTx',
      )
      .mockRejectedValue(new Error('panne'));
    expect(await badges.processPendingEventSyncs(now, 1000)).toBe(0);
    spy.mockRestore();
    const sync = await prisma.badge_sync.findUniqueOrThrow({
      where: { event_id: s.eventId },
    });
    expect(sync).toMatchObject({ attempts: 1, last_error: 'Error' });
    expect(sync.next_attempt_at!.getTime()).toBeGreaterThan(now.getTime());
    // « Redémarrage » : nouvelle instance, passage après le délai
    const restarted = new BadgeService(prisma, karma);
    await restarted.processPendingEventSyncs(
      new Date(now.getTime() + 2 * 60_000),
      1000,
    );
    expect(await codesOf('organization', orgId)).toEqual([
      'organization.events.1',
    ]);
    expect(
      await prisma.badge_sync.findUniqueOrThrow({
        where: { event_id: s.eventId },
      }),
    ).toMatchObject({ next_attempt_at: null, attempts: 0 });
  });

  it('initialisation : silencieuse (aucune notification), simulation sans écriture, seconde exécution sans effet', async () => {
    const s = await scenario([{ categories: [CAT.service] }], [DOM.social]);
    const a = await s.assign(0, 0, users.v1);
    await prisma.karma_event.create({
      data: {
        user_id: users.v1.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: s.tasks[0].slotIds[0],
        assignment_id: a.id,
        decided_by_id: users.owner.userId,
      },
    });
    await prisma.event.update({
      where: { id: s.eventId },
      data: { status: event_status.end },
    });
    const dry = (await badges.initialize(true)) as {
      awards: Record<string, number>;
    };
    expect(dry.awards['volunteer/grant']).toBeGreaterThanOrEqual(1);
    expect(await codesOf('volunteer', users.v1.userId)).toEqual([]);
    expect(
      await prisma.badge_event_snapshot.count({
        where: { event_id: s.eventId },
      }),
    ).toBe(0);
    await badges.initialize(false);
    expect(await has(users.v1, 'volunteer.events.1')).toBe(true);
    expect(await codesOf('organization', orgId)).toEqual([
      'organization.events.1',
    ]);
    expect(await badgeNotifications(users.v1.userId)).toHaveLength(0);
    expect(await badgeNotifications(users.owner.userId)).toHaveLength(0);
    const log = await prisma.badge_award_log.findMany({
      where: { award: { owner_type: 'volunteer', owner_id: users.v1.userId } },
    });
    expect(log.every((l) => l.initial)).toBe(true);
    const again = (await badges.initialize(false)) as {
      awards: Record<string, number>;
      factsWritten: number;
      snapshotsFrozen: number;
    };
    expect(again).toMatchObject({
      awards: {},
      factsWritten: 0,
      snapshotsFrozen: 0,
    });
  });

  it('préférence « informations internes » désactivée : badge attribué sans notification', async () => {
    await prisma.notification_preference.create({
      data: { user_id: users.v2.userId, info_in_app: false },
    });
    try {
      await participate(users.v2);
      expect(await has(users.v2, 'volunteer.events.1')).toBe(true);
      expect(await badgeNotifications(users.v2.userId)).toHaveLength(0);
    } finally {
      await prisma.notification_preference.deleteMany({
        where: { user_id: users.v2.userId },
      });
    }
  });

  it('permissions : badges d’association publics, progression pour l’équipe ; badges d’un bénévole dans le seul contexte d’un événement', async () => {
    const s = await participate(users.v1);
    await closeEvent(s.eventId);
    // Fiche publique : badges visibles, progression réservée à l'équipe
    const pub = await reputation.organizationBadges(orgId, users.outsider);
    expect(pub.earned.map((b) => b.code)).toEqual(['organization.events.1']);
    expect(pub.progress).toBeNull();
    expect(
      (await reputation.organizationBadges(orgId, users.manager)).progress,
    ).not.toBeNull();
    expect(
      (await reputation.organizationBadges(orgId, users.admin)).progress,
    ).not.toBeNull();
    await prisma.organization.update({
      where: { id: orgId },
      data: { status: organization_status.suspended },
    });
    try {
      await expect(
        reputation.organizationBadges(orgId, users.outsider),
      ).rejects.toBeInstanceOf(NotFoundException);
    } finally {
      await prisma.organization.update({
        where: { id: orgId },
        data: { status: organization_status.active },
      });
    }
    // Bénévole affecté : badges visibles par l'équipe, sans progression ni historique
    const seen = await reputation.volunteerInEvent(
      s.eventId,
      users.v1.userId,
      users.manager,
    );
    expect(seen.earned.map((b) => b.code)).toEqual(['volunteer.events.1']);
    expect(Object.keys(seen)).toEqual(['volunteerId', 'earned']);
    expect(Object.keys(seen.earned[0])).not.toContain('firstAwardedAt');
    await expect(
      reputation.volunteerInEvent(s.eventId, users.v1.userId, users.outsider),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Hors contexte (aucune candidature ni affectation) : 404, pas d'annuaire
    await expect(
      reputation.volunteerInEvent(s.eventId, users.v2.userId, users.manager),
    ).rejects.toBeInstanceOf(NotFoundException);
    // Ses propres badges : lui seul (route /badges/me)
    expect((await reputation.mine(users.v2)).earned).toEqual([]);
  });

  it('réputation (6d.2) : synthèse publique sans identité ni progression ; deux associations cloisonnées', async () => {
    // Association B (propriétaire : outsider), aucune activité
    const other = await prisma.organization.create({
      data: {
        name: `Asso 6b B ${SUFFIX}`,
        description: 'Seconde association 6d.2',
        user_id: users.outsider.userId,
        address_id: (
          await prisma.address.create({
            data: { city: 'Nancy', postal_code: '54000', country: 'France' },
          })
        ).id,
      },
    });
    const empty = await reputation.organizationReputation(other.id, undefined);
    expect(empty).toEqual({
      organizationId: other.id,
      karma: { balance: 100, scale: { initial: 100, min: 0, max: 200 } },
      stats: { realizedEvents: 0, distinctVolunteers: 0 },
      badges: [],
      reviews: {
        count: 0,
        overall: null,
        criteria: { organization: null, welcome: null, communication: null },
      },
    });

    const s = await participate([users.v1, users.v2]);
    await closeEvent(s.eventId);
    await karma.processOrganizationSync(s.eventId);
    const rep = await reputation.organizationReputation(orgId, undefined);
    expect(rep.karma.balance).toBe(110);
    expect(rep.stats).toEqual({ realizedEvents: 1, distinctVolunteers: 2 });
    expect(rep.badges.map((b) => b.code)).toEqual(['organization.events.1']);
    // Aucune identité, aucun événement, aucune progression ni historique
    const text = JSON.stringify(rep);
    for (const u of [users.v1, users.v2, users.owner])
      expect(text).not.toContain(`"${u.userId}"`);
    expect(Object.keys(rep).sort()).toEqual(
      ['badges', 'karma', 'organizationId', 'reviews', 'stats'].sort(),
    );
    expect(text).not.toMatch(/eventId|progress|history|userId|volunteer_id/i);
    expect(Object.keys(rep.badges[0])).not.toContain('firstAwardedAt');
    // B reste vierge : rien de A ne fuit
    expect(
      (await reputation.organizationReputation(other.id, users.manager)).stats,
    ).toEqual({ realizedEvents: 0, distinctVolunteers: 0 });

    // Équipe de A sur B : ni progression, ni historique, ni modération
    expect(
      (await reputation.organizationBadges(other.id, users.manager)).progress,
    ).toBeNull();
    await expect(
      karma.organizationHistory(other.id, users.manager, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      karma.organizationHistory(orgId, users.outsider, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      (await karma.organizationHistory(orgId, users.manager, {})).items,
    ).toHaveLength(1);
    expect(
      (await karma.organizationKarma(orgId, users.owner)).scale.rules,
    ).toEqual({ eventCompleted: 10 });

    // Association archivée : réputation invisible du public, visible de son équipe
    await prisma.organization.update({
      where: { id: other.id },
      data: { status: organization_status.archived },
    });
    await expect(
      reputation.organizationReputation(other.id, undefined),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      reputation.organizationReputation(other.id, users.owner),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      (await reputation.organizationReputation(other.id, users.outsider))
        .organizationId,
    ).toBe(other.id);
    expect(
      (await reputation.organizationReputation(other.id, users.admin))
        .organizationId,
    ).toBe(other.id);
  });

  it('repères de candidature et profil (6d.3) : groupés, badges de la catégorie de mission, contexte d’événement', async () => {
    let last = await participate(users.v1, [CAT.service]);
    for (let i = 0; i < 2; i++) {
      await closeEvent(last.eventId);
      last = await participate(users.v1, [CAT.service]);
    }
    await closeEvent(last.eventId);
    const marks = await volunteerHighlights(
      prisma,
      [users.v1.userId, users.v2.userId],
      [CAT.service, CAT.accueil],
    );
    const v1 = marks.get(users.v1.userId)!;
    expect(v1.realizedEvents).toBe(3);
    // Meilleur badge de participation + Bronze de la catégorie (identifiant stable `ref_key`)
    expect(
      v1.badges.map((b) => `${b.family}|${b.refKey}|${b.tier}`).sort(),
    ).toEqual(
      [
        'volunteer_general|null|null',
        `volunteer_category|${CAT.service}|bronze`,
      ].sort(),
    );
    expect(Object.keys(v1.badges[0]).sort()).toEqual(
      [
        'code',
        'family',
        'icon',
        'name',
        'refKey',
        'refLabel',
        'threshold',
        'tier',
      ].sort(),
    );
    // Mission d'une autre catégorie : badge de catégorie écarté ; nouveau bénévole : légitime
    expect(
      relevantExperience(v1, [CAT.accueil]).badges.map((b) => b.family),
    ).toEqual(['volunteer_general']);
    expect(marks.get(users.v2.userId)).toEqual({
      realizedEvents: 0,
      badges: [],
    });
    expect(relevantExperience(undefined, [CAT.service])).toEqual({
      realizedEvents: 0,
      badges: [],
    });

    // Profil : équipe de l'événement, bénévole de CET événement
    const profile = await reputation.volunteerProfileInEvent(
      last.eventId,
      users.v1.userId,
      users.manager,
    );
    expect(profile.stats).toMatchObject({
      realizedEvents: 3,
      distinctCategories: 1,
    });
    expect(profile.karma.balance).toBe(130);
    expect(profile.reviews.count).toBe(0);
    expect(profile.badges.length).toBeGreaterThanOrEqual(2);
    const text = JSON.stringify(profile);
    expect(text).not.toMatch(
      /mail|phone|password|progress|history|reason|attachment|firstAwardedAt|report/i,
    );
    // Hors contexte : bénévole d'un autre événement, tiers, association B
    const other = await participate(users.v2);
    await expect(
      reputation.volunteerProfileInEvent(
        other.eventId,
        users.v1.userId,
        users.manager,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      reputation.volunteerProfileInEvent(
        last.eventId,
        users.v1.userId,
        users.outsider,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const orgB = await prisma.organization.create({
      data: {
        name: `Asso 6b C ${SUFFIX}`,
        description: 'Association 6d.3',
        user_id: users.outsider.userId,
        address_id: (
          await prisma.address.create({
            data: { city: 'Nancy', postal_code: '54000', country: 'France' },
          })
        ).id,
      },
    });
    const eventB = await scenario([{ categories: [] }], [], orgB.id);
    await eventB.assign(0, 0, users.v1);
    await expect(
      reputation.volunteerProfileInEvent(
        eventB.eventId,
        users.v1.userId,
        users.manager,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      (
        await reputation.volunteerProfileInEvent(
          eventB.eventId,
          users.v1.userId,
          users.outsider,
        )
      ).volunteer.id,
    ).toBe(users.v1.userId);
  });

  it('administration du catalogue (6d.4) : création validée, rattrapage silencieux, textes, archivage, réactivation, nouvelle version', async () => {
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        if (e instanceof HttpException)
          return (e.getResponse() as { code?: string }).code ?? e.getStatus();
        throw e;
      }
      return 'OK';
    };
    const admin = users.admin;
    // Deux participations validées AVANT la création du badge
    for (let i = 0; i < 2; i++) await participate(users.v1);
    const base = {
      family: 'volunteer_general' as const,
      criterion: 'events' as const,
      threshold: 2,
      name: 'Deux fois présent',
      description: 'Deux participations validées.',
      icon: 'sprout',
    };
    // Ensemble fermé : critère hors famille, référence interdite / manquante, icône inconnue
    expect(
      await code(
        badgeAdmin.create({ ...base, criterion: 'realized_events' }, admin),
      ),
    ).toBe('BADGE_CRITERION_INVALID');
    expect(
      await code(badgeAdmin.create({ ...base, refKey: CAT.service }, admin)),
    ).toBe('BADGE_REF_INVALID');
    expect(
      await code(
        badgeAdmin.create(
          {
            ...base,
            family: 'volunteer_category',
            criterion: 'category_events',
          },
          admin,
        ),
      ),
    ).toBe('BADGE_REF_REQUIRED');
    expect(
      await code(badgeAdmin.create({ ...base, icon: 'skull' }, admin)),
    ).toBe('BADGE_ICON_INVALID');
    // Mêmes conditions qu'un badge livré : refusé
    expect(
      await code(badgeAdmin.create({ ...base, threshold: 5 }, admin)),
    ).toBe('BADGE_CONDITIONS_EXIST');

    const created = await badgeAdmin.create(base, admin);
    expect(created.code).toBe('custom.volunteer_general.events.2');
    await badges.reconcilePendingDefinitions();
    expect(await has(users.v1, created.code)).toBe(true);
    // Rattrapage silencieux : aucune notification pour ce badge
    expect(
      (
        await prisma.notification.findMany({
          where: { user_id: users.v1.userId, kind: 'badge_awarded' },
        })
      ).filter((n) => n.title.includes('Deux fois présent')),
    ).toHaveLength(0);
    const fresh = await badgeAdmin.findOne(created.id);
    expect(fresh).toMatchObject({ awards: 1, pendingReconciliation: false });
    expect(fresh.history[0]).toMatchObject({ action: 'create' });

    // Textes : verrou optimiste, acquis conservés
    expect(
      await code(
        badgeAdmin.update(
          created.id,
          { ...base, name: 'Renommé', version: 99 },
          admin,
        ),
      ),
    ).toBe('STALE_BADGE');
    const renamed = await badgeAdmin.update(
      created.id,
      { name: 'Fidèle', description: 'Deux fois.', icon: 'flag', version: 1 },
      admin,
    );
    expect(renamed).toMatchObject({ name: 'Fidèle', version: 2, awards: 1 });

    // Archivage : acquis conservé, plus de nouvelle attribution
    const archived = await badgeAdmin.archive(created.id, 2, admin);
    expect(archived).toMatchObject({ status: 'archived', awards: 1 });
    await participate(users.v2);
    await participate(users.v2);
    await badges.reconcilePendingDefinitions();
    expect(await has(users.v2, created.code)).toBe(false);
    expect(await has(users.v1, created.code)).toBe(true);
    // Le cycle de vie ne recrée ni ne réactive une définition archivée
    await badges.ensureCatalog();
    expect(
      (await prisma.badge_definition.findUnique({ where: { id: created.id } }))!
        .status,
    ).toBe('archived');

    // Réactivation : rattrapage silencieux des bénévoles déjà éligibles
    await badgeAdmin.reactivate(created.id, 3, admin);
    await badges.reconcilePendingDefinitions();
    expect(await has(users.v2, created.code)).toBe(true);

    // Changer les conditions = nouvelle définition, l'ancienne archivée (sens historique conservé)
    const next = await badgeAdmin.create(
      {
        ...base,
        threshold: 3,
        name: 'Trois fois',
        replacesId: created.id,
        replacesVersion: 4,
      },
      admin,
    );
    const old = await badgeAdmin.findOne(created.id);
    expect(old).toMatchObject({ status: 'archived', awards: 2, threshold: 2 });
    expect(next).toMatchObject({ status: 'active', threshold: 3 });

    // Nettoyage des définitions de test (jamais de suppression côté produit)
    await prisma.badge_award_log.deleteMany({
      where: { award: { definition_id: { in: [created.id, next.id] } } },
    });
    await prisma.badge_award.deleteMany({
      where: { definition_id: { in: [created.id, next.id] } },
    });
    await prisma.badge_definition.deleteMany({
      where: { id: { in: [created.id, next.id] } },
    });
  });

  it('catégories (6d.4) : libellé corrigé sans perte de référence, badges affichés avec le libellé, doublons refusés', async () => {
    const admin = users.admin;
    for (let i = 0; i < 3; i++) await participate(users.v1, [CAT.accueil]);
    const before = await categoriesAdmin.findOne(CAT.accueil);
    const updated = await categoriesAdmin.update(
      CAT.accueil,
      { label: `Accueil corrigé ${SUFFIX}`, version: before.version },
      admin,
    );
    expect(updated).toMatchObject({
      name: CAT.accueil,
      displayName: `Accueil corrigé ${SUFFIX}`,
    });
    // Références intactes : badge acquis, faits, définitions inchangées
    const mine = await reputation.mine(users.v1);
    const bronze = mine.earned.find(
      (b) => b.family === 'volunteer_category' && b.refKey === CAT.accueil,
    )!;
    expect(bronze).toMatchObject({
      refLabel: `Accueil corrigé ${SUFFIX}`,
      name: `Accueil corrigé ${SUFFIX} — Bronze`,
    });
    expect(
      (await prisma.badge_definition.findFirst({
        where: {
          family: 'volunteer_category',
          ref_key: CAT.accueil,
          tier: 'bronze',
        },
      }))!.name,
    ).toBe(`${CAT.accueil} — Bronze`);
    // Doublon sémantique d'un autre intitulé : refusé ; concurrence : refusée
    await expect(
      categoriesAdmin.update(
        CAT.service,
        { label: CAT.accueil.toUpperCase(), version: 1 },
        admin,
      ),
    ).rejects.toBeInstanceOf(HttpException);
    await expect(
      categoriesAdmin.update(
        CAT.accueil,
        { label: 'x', version: before.version },
        admin,
      ),
    ).rejects.toBeInstanceOf(HttpException);
    // Archivage puis réactivation : badges générés ni recréés ni réactivés
    await prisma.badge_definition.updateMany({
      where: {
        family: 'volunteer_category',
        ref_key: CAT.accueil,
        tier: 'gold',
      },
      data: { status: 'archived', archived_at: new Date() },
    });
    let c = await categoriesAdmin.update(
      CAT.accueil,
      { archived: true, version: updated.version },
      admin,
    );
    c = await categoriesAdmin.update(
      CAT.accueil,
      { archived: false, version: c.version },
      admin,
    );
    await badges.ensureCatalog();
    expect(
      (await prisma.badge_definition.findFirst({
        where: {
          family: 'volunteer_category',
          ref_key: CAT.accueil,
          tier: 'gold',
        },
      }))!.status,
    ).toBe('archived');
    const history = await categoriesAdmin.history(CAT.accueil);
    expect(history.map((h) => h.action)).toEqual([
      'reactivate',
      'archive',
      'update_label',
    ]);
    await categoriesAdmin.update(
      CAT.accueil,
      { label: null, version: c.version },
      admin,
    );
  });

  it('catégories (6d.4) : créations et libellés concurrents équivalents, un seul accepté (contrainte SQL)', async () => {
    const admin = users.admin;
    const results = await Promise.allSettled([
      categoriesAdmin.create({ name: `Sécurité 6b ${SUFFIX}` }, admin),
      categoriesAdmin.create({ name: `securite 6b ${SUFFIX}` }, admin),
      categoriesAdmin.create({ name: `SÉCURITÉ-6b-${SUFFIX}` }, admin),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(1);
    for (const r of results)
      if (r.status === 'rejected')
        expect((r.reason as HttpException).getResponse()).toMatchObject({
          code: 'CATEGORY_EXISTS',
        });
    const winner = (ok[0] as PromiseFulfilledResult<{ name: string }>).value;
    expect(
      await prisma.skill_category_key.findMany({
        where: { category_name: winner.name },
        select: { key: true, kind: true },
      }),
    ).toEqual([{ key: `securite 6b ${SUFFIX}`, kind: 'name' }]);
    // Libellé d'une catégorie contre identifiant d'une nouvelle, en concurrence
    const other = await categoriesAdmin.create(
      { name: `Gardiennage 6b ${SUFFIX}` },
      admin,
    );
    const race = await Promise.allSettled([
      categoriesAdmin.update(
        other.name,
        { label: `Surveillance 6b ${SUFFIX}`, version: other.version },
        admin,
      ),
      categoriesAdmin.create({ name: `surveillance 6b ${SUFFIX}` }, admin),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    // Libellé libéré puis réutilisable ; identifiant toujours réservé
    const all = await prisma.skill_category_key.findMany({
      where: { category_name: { in: [winner.name, other.name] } },
    });
    expect(
      all.some((k) => k.kind === 'name' && k.category_name === other.name),
    ).toBe(true);
  });

  it('6e : version remplacée puis correction de présence, rattrapage interrompu repris, aucune attribution arbitraire', async () => {
    const admin = users.admin;
    const v = users.v1;
    const s1 = await scenario([{ categories: [] }]);
    const a1 = await s1.assign(0, 0, v);
    const r1 = await present(a1.id);
    await participate(v);
    const base = {
      family: 'volunteer_general' as const,
      criterion: 'events' as const,
      threshold: 2,
      name: 'Deux fois 6e',
      description: 'Deux participations.',
      icon: 'sprout',
    };
    // Rattrapage interrompu (après la réponse ET au passage suivant) : la définition reste en
    // file, reprise une fois l'incident levé
    const spy = jest
      .spyOn(badges as unknown as { catchUp: () => Promise<void> }, 'catchUp')
      .mockRejectedValue(new Error('interruption simulée'));
    const created = await badgeAdmin.create(base, admin);
    await expect(badges.reconcilePendingDefinitions()).rejects.toThrow(
      'interruption simulée',
    );
    spy.mockRestore();
    expect(
      (await prisma.badge_definition.findUnique({ where: { id: created.id } }))!
        .reconciled_at,
    ).toBeNull();
    expect(await has(v, created.code)).toBe(false);
    await badges.ensureCatalog();
    expect(await has(v, created.code)).toBe(true);
    // Nouvelle version (3 remplacements) : ancienne archivée, acquis conservé, nouvelle rattrapée
    const fresh = await badgeAdmin.findOne(created.id);
    const next = await badgeAdmin.create(
      {
        ...base,
        threshold: 3,
        family: 'volunteer_general',
        criterion: 'late_replacements',
        name: 'Remplaçant 6e',
        replacesId: created.id,
        replacesVersion: fresh.version,
      },
      admin,
    );
    await badges.reconcilePendingDefinitions();
    // Aucun remplacement réalisé : la nouvelle définition n'est pas attribuée (pas d'arbitraire)
    expect(await has(v, next.code)).toBe(false);
    expect(await has(v, created.code)).toBe(true);
    // Correction de présence sous le seuil : la définition archivée est retirée quand même
    await absent(a1.id, 'justified', r1.id);
    expect(await has(v, created.code)).toBe(false);
    // Aucune notification pour ces définitions administratives
    expect(
      (await badgeNotifications(v.userId)).filter((n) => /6e/.test(n.title)),
    ).toEqual([]);
    await prisma.badge_award_log.deleteMany({
      where: { award: { definition_id: { in: [created.id, next.id] } } },
    });
    await prisma.badge_award.deleteMany({
      where: { definition_id: { in: [created.id, next.id] } },
    });
    await prisma.badge_definition.deleteMany({
      where: { id: { in: [created.id, next.id] } },
    });
  });

  it('anonymisation : faits et badges personnels supprimés, plus aucune progression ; bénévole toujours compté par l’association', async () => {
    const s = await participate([users.v2, users.v1]);
    await closeEvent(s.eventId);
    expect(await has(users.v2, 'volunteer.events.1')).toBe(true);
    // Comme AccountDeletionService (même transaction, mêmes suppressions)
    await readCommitted(prisma, async (tx) => {
      await tx.badge_award.deleteMany({
        where: { owner_type: 'volunteer', owner_id: users.v2.userId },
      });
      await tx.achievement_fact.deleteMany({
        where: { owner_type: 'volunteer', owner_id: users.v2.userId },
      });
      await tx.user.update({
        where: { id: users.v2.userId },
        data: { deleted_at: new Date() },
      });
    });
    try {
      await readCommitted(prisma, (tx) =>
        karma.requestOrganizationSync(tx, s.eventId),
      );
      await badges.processEventSync(s.eventId);
      await readCommitted(prisma, (tx) =>
        badges.reconcileVolunteerEvent(tx, users.v2.userId, s.eventId),
      );
      expect(await codesOf('volunteer', users.v2.userId)).toEqual([]);
      expect(
        await prisma.achievement_fact.count({
          where: { owner_type: 'volunteer', owner_id: users.v2.userId },
        }),
      ).toBe(0);
      await expect(
        reputation.volunteerInEvent(s.eventId, users.v2.userId, users.owner),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(
        await prisma.achievement_fact.count({
          where: {
            owner_type: 'organization',
            owner_id: orgId,
            kind: 'volunteer',
            active: true,
          },
        }),
      ).toBe(2);
    } finally {
      await prisma.user.update({
        where: { id: users.v2.userId },
        data: { deleted_at: null },
      });
    }
  });
});
