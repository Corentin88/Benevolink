import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';

@Injectable()
export class SkillService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: string): Promise<string[]> {
    const q = query.trim().slice(0, 100);
    const skills = await this.prisma.skill.findMany({
      where: q ? { name: { contains: q } } : undefined,
      select: { name: true },
      orderBy: { name: 'asc' },
      take: 20,
    });
    return skills.map((s) => s.name);
  }
}
