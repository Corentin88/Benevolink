import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { ConflictException } from '@nestjs/common';
import { DomainService } from './domain.service';

const prismaMock = {
  domain: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
};

jest.mock('../../prisma/prisma.service', () => ({
  PrismaService: jest.fn().mockImplementation(() => prismaMock),
}));

describe('domain', () => {
  let service: DomainService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DomainService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    service = module.get<DomainService>(DomainService);
  });

  describe('when the findOne Method is called', () => {
    it('should return a existant domain', async () => {
      const fakePrismaData = {
        id: 123,
        name: 'super Domain',
      };
      prismaMock.domain.findUnique.mockResolvedValue(fakePrismaData);
      const result = await service.findOne('super Domain');
      expect(result).toBe(fakePrismaData);
      expect(prismaMock.domain.findUnique).toHaveBeenCalledTimes(1);
      expect(prismaMock.domain.findUnique).toHaveBeenCalledWith({
        where: { name: 'super Domain' },
      });
    });
  });
  describe('when the findAll Method is called', () => {
    it('should return all domains', async () => {
      const fakePrismaData = [
        {
          id: 123,
          name: 'super Domain',
        },
        {
          id: 456,
          name: 'mega Domain',
        },
      ];
      prismaMock.domain.findMany.mockResolvedValue(fakePrismaData);
      const result = await service.findAll();
      expect(result).toBe(fakePrismaData);
      expect(prismaMock.domain.findMany).toHaveBeenCalledTimes(1);
    });
  });
  describe('when the update Method is called', () => {
    it('should update a domain', async () => {
      const fakePrismaData = {
        id: 123,
        name: 'mega Domain',
      };
      prismaMock.domain.update.mockResolvedValue(fakePrismaData);
      const result = await service.update('super Domain', {
        name: 'mega Domain',
      });
      expect(result).toBe(fakePrismaData);
      expect(prismaMock.domain.update).toHaveBeenCalledTimes(1);
      expect(prismaMock.domain.update).toHaveBeenCalledWith({
        where: { name: 'super Domain' },
        data: { name: 'mega Domain' },
      });
    });
  });
  describe('when the remove Method is called', () => {
    it('should remove a domain', async () => {
      const fakePrismaData = {
        id: 123,
        name: 'mega Domain',
      };
      prismaMock.domain.delete.mockResolvedValue(fakePrismaData);
      const result = await service.remove('mega Domain');
      expect(result).toBe(fakePrismaData);
      expect(prismaMock.domain.delete).toHaveBeenCalledTimes(1);
      expect(prismaMock.domain.delete).toHaveBeenCalledWith({
        where: { name: 'mega Domain' },
      });
    });
  });

  describe('domaine par défaut « Autre » (protégé)', () => {
    beforeEach(() => jest.clearAllMocks());

    it.each(['Autre', 'autre', ' AUTRE '])(
      'refuse de supprimer « %s » (409), sans écriture',
      async (name) => {
        await expect(service.remove(name)).rejects.toThrow(ConflictException);
        expect(prismaMock.domain.delete).not.toHaveBeenCalled();
      },
    );

    it('refuse de renommer « Autre » (409), sans écriture', async () => {
      await expect(service.update('Autre', { name: 'Divers' })).rejects.toThrow(
        ConflictException,
      );
      expect(prismaMock.domain.update).not.toHaveBeenCalled();
    });

    it('un domaine dont le nom contient « autre » reste modifiable', async () => {
      prismaMock.domain.findUnique.mockResolvedValue({
        name: 'Autres loisirs',
      });
      prismaMock.domain.delete.mockResolvedValue({ name: 'Autres loisirs' });
      await expect(service.remove('Autres loisirs')).resolves.toEqual({
        name: 'Autres loisirs',
      });
    });
  });
});
