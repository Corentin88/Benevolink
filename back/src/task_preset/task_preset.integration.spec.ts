/**
 * Jalon 3d — modèles de tâches : compétences suggérées = compétences publiées du catalogue,
 * anciennes catégories en archive. Base benevolink_test.
 */
import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { task_status, task_type } from 'prisma/generated/prisma/enums';
import { TaskPresetService } from './task_preset.service';

const SUFFIX = `${Date.now()}`;
const OK_SKILL = `Logistique 3d ${SUFFIX}`;
const PENDING_SKILL = `Jonglage 3d ${SUFFIX}`;
const NAME = `Modèle 3d ${SUFFIX}`;

describe('Modèles de tâches (intégration)', () => {
  let prisma: PrismaService;
  let presets: TaskPresetService;

  const purge = async () => {
    const ids = (
      await prisma.task_preset.findMany({
        where: { name: { startsWith: NAME } },
        select: { id: true },
      })
    ).map((p) => p.id);
    await prisma.taskpreset_skill_category.deleteMany({
      where: { taskpreset_id: { in: ids } },
    });
    await prisma.task_preset.deleteMany({ where: { id: { in: ids } } });
    await prisma.skill.deleteMany({
      where: { name: { in: [OK_SKILL, PENDING_SKILL] } },
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TaskPresetService, PrismaService],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    presets = moduleRef.get(TaskPresetService);
    await purge();
    await prisma.skill.create({ data: { name: OK_SKILL, status: 'approved' } });
    await prisma.skill.create({
      data: { name: PENDING_SKILL, status: 'pending' },
    });
    await prisma.skill_category.upsert({
      where: { name: 'Autre' },
      update: {},
      create: { name: 'Autre' },
    });
  });

  afterAll(async () => {
    try {
      await purge();
    } finally {
      await prisma.$disconnect();
    }
  });

  const dto = (skills?: string[]) => ({
    name: NAME,
    status: task_status.in_progress,
    type: task_type.during,
    number_of_volunteer: 2,
    skills,
  });

  it('création : seules les compétences publiées du catalogue sont acceptées', async () => {
    const created = await presets.create(dto([OK_SKILL]));
    expect(created.skills).toEqual([OK_SKILL]);
    expect(created).toMatchObject({ category: null, categories: [] });
    await expect(presets.create(dto([PENDING_SKILL]))).rejects.toThrow(
      BadRequestException,
    );
    await expect(presets.create(dto(['Inexistante']))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('catégorie de mission suggérée (6b) : catégorie du catalogue non archivée', async () => {
    const withCategory = await presets.create({ ...dto(), category: 'Autre' });
    expect(withCategory).toMatchObject({
      category: 'Autre',
      categories: ['Autre'],
    });
    await expect(
      presets.create({ ...dto(), category: 'Inexistante 6b' }),
    ).rejects.toThrow(BadRequestException);
    await prisma.skill_category.update({
      where: { name: 'Autre' },
      data: { archived_at: new Date() },
    });
    try {
      await expect(
        presets.create({ ...dto(), category: 'Autre' }),
      ).rejects.toThrow(BadRequestException);
      // Lecture d'un modèle existant toujours possible
      expect((await presets.findOne(withCategory.id)).category).toBe('Autre');
    } finally {
      await prisma.skill_category.update({
        where: { name: 'Autre' },
        data: { archived_at: null },
      });
    }
  });

  it('ancien modèle : catégories exposées en archive, suppression explicite sans erreur', async () => {
    const legacy = await prisma.task_preset.create({
      data: {
        name: `${NAME} ancien`,
        status: task_status.in_progress,
        type: task_type.before,
        number_of_volunteer: 1,
        taskpreset_skill_category: {
          create: [{ skill_category: { connect: { name: 'Autre' } } }],
        },
      },
    });
    const read = await presets.findOne(legacy.id);
    expect(read.skills).toEqual([]);
    expect(read).toMatchObject({ category: 'Autre', categories: ['Autre'] });
    await expect(presets.remove(legacy.id)).resolves.toEqual({
      id: legacy.id,
      deleted: true,
    });
    await expect(presets.findOne(legacy.id)).rejects.toThrow(NotFoundException);
  });
});
