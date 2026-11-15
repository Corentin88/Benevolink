// skill.service.spec.ts

import { Test, TestingModule } from '@nestjs/testing';
import { SkillService } from './skill.service';

describe('SkillService', () => {
  let service: SkillService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [SkillService],
    }).compile();

    service = module.get<SkillService>(SkillService);
  });

  it('devrait être défini', () => {
    // Vérifie juste que le service peut être instancié
    expect(service).toBeDefined();
  });
});
