import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { SkillCategoryService } from './skill_category.service';
import { normalizeCategory } from './mission-categories';

const prismaMock = {
  skill_category: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
  },
  task_skill_category: { count: jest.fn() },
  taskpreset_skill_category: { count: jest.fn() },
  skill_has_category: { count: jest.fn() },
  achievement_fact: { count: jest.fn() },
  badge_definition: { updateMany: jest.fn() },
  admin_action_log: { create: jest.fn() },
  skill_category_key: { createMany: jest.fn(), deleteMany: jest.fn() },
  $transaction: jest.fn(),
};
const admin = { userId: 1, role: 'admin' } as never;
const row = (name: string, label: string | null = null) => ({
  name,
  label,
  version: 1,
  archived_at: null,
});

describe('skill_category', () => {
  let service: SkillCategoryService;

  beforeEach(async () => {
    jest.resetAllMocks();
    prismaMock.$transaction.mockImplementation(
      (fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock),
    );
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

  it('refuse un doublon sémantique (identifiant ou libellé)', async () => {
    prismaMock.skill_category.findMany.mockResolvedValue([
      row('Securité'),
      row('Logistique', 'Logistique et matériel'),
    ]);
    await expect(
      service.create({ name: 'Sécurité' }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.create({ name: 'logistique et MATERIEL' }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.skill_category.create).not.toHaveBeenCalled();
  });

  it('collision SQL d’un intitulé réservé (écriture concurrente) : 409 CATEGORY_EXISTS', async () => {
    prismaMock.skill_category.findMany.mockResolvedValue([]);
    prismaMock.skill_category.create.mockResolvedValue(row('Sécurité'));
    prismaMock.skill_category_key.createMany.mockRejectedValue(
      Object.assign(new Error('Unique constraint'), { code: 'P2002' }),
    );
    await expect(
      service.create({ name: 'Sécurité' }, admin),
    ).rejects.toMatchObject({ response: { code: 'CATEGORY_EXISTS' } });
  });

  it('corrige le libellé sans renommer l’identifiant, journalisé', async () => {
    prismaMock.skill_category.findUnique.mockResolvedValue(row('Securité'));
    prismaMock.skill_category.findMany.mockResolvedValue([row('Securité')]);
    prismaMock.skill_category.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.skill_category.findUniqueOrThrow.mockResolvedValue(
      row('Securité', 'Sécurité'),
    );
    const out = await service.update(
      'Securité',
      { label: 'Sécurité', version: 1 },
      admin,
    );
    expect(prismaMock.skill_category.updateMany).toHaveBeenCalledWith({
      where: { name: 'Securité', version: 1 },
      data: { version: { increment: 1 }, label: 'Sécurité' },
    });
    expect(out).toMatchObject({ name: 'Securité', displayName: 'Sécurité' });
    expect(prismaMock.admin_action_log.create).toHaveBeenCalled();
  });

  it('modification concurrente refusée (version)', async () => {
    prismaMock.skill_category.findUnique.mockResolvedValue(row('Service'));
    prismaMock.skill_category.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.update('Service', { archived: true, version: 1 }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.admin_action_log.create).not.toHaveBeenCalled();
  });

  it('refuse de supprimer une catégorie utilisée', async () => {
    prismaMock.skill_category.findUnique.mockResolvedValue(row('Service'));
    prismaMock.task_skill_category.count.mockResolvedValue(2);
    prismaMock.taskpreset_skill_category.count.mockResolvedValue(0);
    prismaMock.skill_has_category.count.mockResolvedValue(0);
    prismaMock.achievement_fact.count.mockResolvedValue(0);
    await expect(service.remove('Service', admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prismaMock.skill_category.delete).not.toHaveBeenCalled();
  });
});
