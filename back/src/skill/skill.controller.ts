import { Controller, Get, Query } from '@nestjs/common';
import { SkillService } from './skill.service';

@Controller('skill')
export class SkillController {
  constructor(private readonly skillService: SkillService) {}

  /** Suggestions du catalogue de compétences (utilisateur connecté), 20 résultats maximum. */
  @Get()
  search(@Query('q') q?: string) {
    return this.skillService.search(typeof q === 'string' ? q : '');
  }
}
