/**
 * Lot 6b — catégorie de mission (option B) : choix par l'organisateur dans le catalogue,
 * indépendante des compétences, obligatoire à la publication, catégorie archivée ou inconnue
 * refusée, ancienne tâche multi-catégories conservée, catégorie figée après une participation
 * validée, droits, initialisation idempotente du catalogue.
 * Base benevolink_test, vrais services et Prisma ; géocodage simulé.
 */
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { task_type, user_role } from 'prisma/generated/prisma/enums';
import { EventService } from 'src/event/event.service';
import { DomainService } from 'src/domain/domain.service';
import { SkillCategoryService } from 'src/skill_category/skill_category.service';
import { SkillCategoryController } from 'src/skill_category/skill_category.controller';
import {
  ensureMissionCategories,
  MISSION_CATEGORIES,
} from 'src/skill_category/mission-categories';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';
import type { CreateTaskDto } from './dto/create-task.dto';
import { TaskService } from './task.service';
import { RewardSyncService } from 'src/reward-sync/reward-sync.service';
import { DAY } from 'src/testing/helpers';

jest.setTimeout(120_000);

const SUFFIX = `${Date.now()}`;
const mailOf = (name: string) => `${name}.6bcat.${SUFFIX}@test.fr`;
const inDays = (d: number, hours = 0) =>
  new Date(Date.now() + d * DAY + hours * 3_600_000);
const CAT = `Logistique 6bcat ${SUFFIX}`;
const OTHER = `Accueil 6bcat ${SUFFIX}`;
const ARCHIVED = `Ancienne 6bcat ${SUFFIX}`;
const SKILL = `Skill 6bcat ${SUFFIX}`;

describe('Catégorie de mission (intégration)', () => {
  let prisma: PrismaService;
  let events: EventService;
  let tasks: TaskService;
  let orgId: number;
  const users: Record<'owner' | 'outsider', AuthUser> = {} as never;

  const purge = async () => {
    const ids = (
      await prisma.user.findMany({
        where: { mail: { contains: '.6bcat.', endsWith: '@test.fr' } },
        select: { id: true },
      })
    ).map((u) => u.id);
    const orgs = await prisma.organization.findMany({
      where: { user_id: { in: ids } },
      select: { id: true, address_id: true },
    });
    const orgIds = orgs.map((o) => o.id);
    const evts = await prisma.event.findMany({
      where: { organization_id: { in: orgIds } },
      select: { id: true, address_id: true },
    });
    const eventIds = evts.map((e) => e.id);
    const taskWhere = { task: { event_id: { in: eventIds } } };
    await prisma.karma_event.deleteMany({ where: { user_id: { in: ids } } });
    await prisma.task_assign.deleteMany({ where: taskWhere });
    await prisma.task_skill.deleteMany({ where: taskWhere });
    await prisma.task_skill_category.deleteMany({ where: taskWhere });
    await prisma.task_slot.deleteMany({ where: taskWhere });
    await prisma.task.deleteMany({ where: { event_id: { in: eventIds } } });
    await prisma.event_status_history.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.badge_sync.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.karma_sync.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.schedule_change.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event_domain.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.media_association.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.badge_event_snapshot.deleteMany({
      where: { event_id: { in: eventIds } },
    });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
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
    await prisma.skill_has_category.deleteMany({
      where: { skill_name: { contains: '6bcat' } },
    });
    await prisma.skill.deleteMany({ where: { name: { contains: '6bcat' } } });
    await prisma.skill_category.deleteMany({
      where: { name: { contains: '6bcat' } },
    });
  };

  const taskDto = (overrides: Partial<CreateTaskDto> = {}): CreateTaskDto => ({
    name: 'Installation',
    description: 'Montage des stands',
    type: task_type.during,
    slots: [{ start: inDays(10, 1), end: inDays(10, 3), capacity: 2 }],
    ...overrides,
  });

  const draft = () =>
    events.create(
      {
        name: 'Forum des associations',
        description: 'Une journée de rencontre',
        organization_id: orgId,
        StartDate: inDays(10),
        EndDate: inDays(10, 8),
        address: {
          street: '1 rue du Parc',
          city: 'Nancy',
          postal_code: '54000',
          country: 'France',
        },
      },
      users.owner,
    );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        EventService,
        RewardSyncService,
        TaskService,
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
    events = moduleRef.get(EventService);
    tasks = moduleRef.get(TaskService);
    await purge();
    for (const name of ['owner', 'outsider'] as const) {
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
          name: `Asso 6bcat ${SUFFIX}`,
          description: 'Association de test',
          user_id: users.owner.userId,
          address_id: address.id,
        },
      })
    ).id;
    await prisma.skill_category.createMany({
      data: [
        { name: CAT },
        { name: OTHER },
        { name: ARCHIVED, archived_at: new Date() },
      ],
    });
    // Compétence reliée à une AUTRE catégorie : ne doit jamais classer la mission
    await prisma.skill.create({
      data: {
        name: SKILL,
        status: 'approved',
        skill_has_category: { create: { skill_Category_name: OTHER } },
      },
    });
  });

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  it('brouillon sans catégorie : publication refusée ; catégorie choisie : publication possible', async () => {
    const event = await draft();
    const task = await tasks.createTask(event.id, taskDto(), users.owner);
    expect(task).toMatchObject({ category: null, categories: [] });
    const refused = (await events
      .publish(event.id, users.owner)
      .catch((e: unknown) => e)) as BadRequestException;
    expect(refused).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify(refused.getResponse())).toContain(
      'choisissez sa catégorie de mission',
    );
    const updated = await tasks.updateTask(
      task.id,
      { category: CAT, version: task.version },
      users.owner,
    );
    expect(updated).toMatchObject({ category: CAT, categories: [CAT] });
    await expect(events.publish(event.id, users.owner)).resolves.toBeTruthy();
  });

  it('catégorie indépendante des compétences ; inconnue ou archivée refusée ; obligatoire sur un événement publié', async () => {
    const event = await draft();
    const task = await tasks.createTask(
      event.id,
      taskDto({ category: CAT, skills: [SKILL] }),
      users.owner,
    );
    expect(task).toMatchObject({ category: CAT, skills: [SKILL] });
    for (const category of [ARCHIVED, 'Inexistante 6bcat'])
      await expect(
        tasks.createTask(event.id, taskDto({ category }), users.owner),
      ).rejects.toBeInstanceOf(BadRequestException);
    await events.publish(event.id, users.owner);
    const missing = (await tasks
      .createTask(event.id, taskDto(), users.owner)
      .catch((e: unknown) => e)) as BadRequestException;
    expect(missing).toBeInstanceOf(BadRequestException);
    expect(missing.getResponse()).toMatchObject({ code: 'CATEGORY_REQUIRED' });
    // Changer les compétences ne change pas la catégorie
    const fresh = await tasks.updateTask(
      task.id,
      { skills: [], version: task.version },
      users.owner,
    );
    expect(fresh).toMatchObject({ category: CAT, skills: [] });
    // Catégorie archivée ensuite : toujours lisible sur la mission existante
    await prisma.skill_category.update({
      where: { name: CAT },
      data: { archived_at: new Date() },
    });
    try {
      const read = await tasks.findAllTaskOneEvent(event.id);
      expect(read[0]).toMatchObject({ category: CAT });
      await expect(
        tasks.updateTask(
          task.id,
          { category: CAT, version: fresh.version },
          users.owner,
        ),
      ).resolves.toMatchObject({ category: CAT }); // inchangée : aucune écriture
    } finally {
      await prisma.skill_category.update({
        where: { name: CAT },
        data: { archived_at: null },
      });
    }
  });

  it('participation validée : catégorie figée (aucune manipulation des réalisations acquises)', async () => {
    const event = await draft();
    const task = await tasks.createTask(
      event.id,
      taskDto({ category: CAT }),
      users.owner,
    );
    const moved = await tasks.updateTask(
      task.id,
      { category: OTHER, version: task.version },
      users.owner,
    );
    expect(moved.category).toBe(OTHER);
    const assignment = await prisma.task_assign.create({
      data: {
        task_id: task.id,
        slot_id: task.slots[0].id,
        user_id: users.outsider.userId,
        active_slot_id: task.slots[0].id,
        slot_task: [],
      },
    });
    await prisma.karma_event.create({
      data: {
        user_id: users.outsider.userId,
        kind: 'participation',
        status: 'confirmed',
        slot_id: task.slots[0].id,
        assignment_id: assignment.id,
        decided_by_id: users.owner.userId,
      },
    });
    const locked = (await tasks
      .updateTask(
        task.id,
        { category: CAT, version: moved.version },
        users.owner,
      )
      .catch((e: unknown) => e)) as ConflictException;
    expect(locked).toBeInstanceOf(ConflictException);
    expect(locked.getResponse()).toMatchObject({ code: 'CATEGORY_LOCKED' });
    // Les autres champs restent modifiables
    await expect(
      tasks.updateTask(
        task.id,
        { name: 'Installation des stands', version: moved.version },
        users.owner,
      ),
    ).resolves.toMatchObject({ category: OTHER });
  });

  it('ancienne tâche classée dans plusieurs catégories : historique conservé, aucune catégorie imposée', async () => {
    const event = await draft();
    const task = await tasks.createTask(event.id, taskDto(), users.owner);
    await prisma.task_skill_category.createMany({
      data: [
        { task_id: task.id, skill_CATEGORY_NAME: CAT },
        { task_id: task.id, skill_CATEGORY_NAME: OTHER },
      ],
    });
    const [read] = await tasks.findAllTaskOneEvent(event.id);
    expect(read).toMatchObject({
      category: null,
      categories: [OTHER, CAT].sort(),
    });
    // Modifier d'autres champs n'efface rien
    const renamed = await tasks.updateTask(
      task.id,
      { name: 'Ancienne mission', version: task.version },
      users.owner,
    );
    expect(renamed.categories).toHaveLength(2);
  });

  it('droits : seule l’équipe de l’association classe ses missions ; lecture du catalogue publique (6d.4)', async () => {
    const event = await draft();
    await expect(
      tasks.createTask(event.id, taskDto({ category: CAT }), users.outsider),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const proto = SkillCategoryController.prototype;
    const roles = (target: object) =>
      Reflect.getMetadata('roles', target) as string[] | undefined;
    const handler = (name: 'findAll' | 'create') =>
      Object.getOwnPropertyDescriptor(proto, name)!.value as object;
    // Lot 6d.4 : lecture du référentiel publique (libellés sur les fiches d'événement)
    expect(Reflect.getMetadata('isPublic', handler('findAll'))).toBe(true);
    expect(roles(SkillCategoryController)).toEqual([user_role.admin]);
    expect(roles(handler('create'))).toBeUndefined(); // hérite : admin seul
  });

  it('initialisation du catalogue : idempotente, sans doublon d’intitulé équivalent', async () => {
    const tx = {
      skill_category: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ name: 'Securité' }, { name: 'LOGISTIQUE' }]),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      skill_category_key: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const created = await ensureMissionCategories(tx as never);
    // Intitulés réservés des catégories ajoutées (6d.4)
    expect(tx.skill_category_key.createMany).toHaveBeenCalled();
    expect(created).not.toContain('Logistique');
    expect(created).toHaveLength(MISSION_CATEGORIES.length - 1);
    // Base réelle : second passage sans effet
    await ensureMissionCategories(prisma);
    expect(await ensureMissionCategories(prisma)).toEqual([]);
  });
});
