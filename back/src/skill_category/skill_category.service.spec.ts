import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { SkillCategoryService } from './skill_category.service';
import { normalizeCategory } from './mission-categories';

const prismaMock = {
  skill_category: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  task_skill_category: { count: jest.fn() },
  taskpreset_skill_category: { count: jest.fn() },
  skill_has_category: { count: jest.fn() },
  achievement_fact: { count: jest.fn() },
};

describe('skill_category', () => {
  let service: SkillCategoryService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SkillCategoryService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();
    service = module.get(SkillCategoryService);
  });

  it('normalise les intitulés (accents, casse, ponctuation)', () => {
    expect(normalizeCategory('Sécurité')).toBe(normalizeCategory('securite'));
    expect(normalizeCategory('Photographie et vidéo')).toBe(
      'photographie et video',
    );
  });

  it('refuse un doublon sémantique', async () => {
    prismaMock.skill_category.findMany.mockResolvedValue([
      { name: 'Securité' },
    ]);
    await expect(service.create({ name: 'Sécurité' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prismaMock.skill_category.create).not.toHaveBeenCalled();
  });

  it('archive sans renommer (identifiant stable)', async () => {
    prismaMock.skill_category.findUnique.mockResolvedValue({ name: 'Service' });
    prismaMock.skill_category.update.mockResolvedValue({ name: 'Service' });
    await service.update('Service', { archived: true });
    expect(prismaMock.skill_category.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: 'Service' },
        data: { archived_at: expect.any(Date) as Date },
      }),
    );
  });

  it('refuse de supprimer une catégorie utilisée', async () => {
    prismaMock.skill_category.findUnique.mockResolvedValue({ name: 'Service' });
    prismaMock.task_skill_category.count.mockResolvedValue(2);
    prismaMock.taskpreset_skill_category.count.mockResolvedValue(0);
    prismaMock.skill_has_category.count.mockResolvedValue(0);
    prismaMock.achievement_fact.count.mockResolvedValue(0);
    await expect(service.remove('Service')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
