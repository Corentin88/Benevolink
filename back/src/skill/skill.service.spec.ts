// skill.service.spec.ts

import { Test, TestingModule } from '@nestjs/testing';
import { SkillService } from './skill.service';
import { PrismaService } from 'prisma/prisma.service';

describe('SkillService', () => {
  let service: SkillService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SkillService,
        {
          provide: PrismaService,
          useValue: { skill: { findMany: jest.fn().mockResolvedValue([]) } },
        },
      ],
    }).compile();

    service = module.get<SkillService>(SkillService);
  });

  it('devrait être défini', () => {
    // Vérifie juste que le service peut être instancié
    expect(service).toBeDefined();
  });
});
