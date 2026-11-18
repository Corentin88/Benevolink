import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { CreateSkillCategoryDto } from './dto/create-skill_category.dto';
import { UpdateSkillCategoryDto } from './dto/update-skill_category.dto';
import { normalizeCategory } from './mission-categories';

const SELECT = { name: true, archived_at: true } as const;

function conflict(message: string, code: string) {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
  });
}

/**
 * Catalogue des catégories de mission (lot 6b). `name` est l'identifiant stable : jamais
 * renommé (les missions et l'historique des badges y font référence). Une catégorie utilisée
 * n'est jamais supprimée : elle est archivée (plus sélectionnable, historique conservé).
 */
@Injectable()
export class SkillCategoryService {
  constructor(private prismaService: PrismaService) {}

  async create(dto: CreateSkillCategoryDto) {
    const name = dto.name.trim();
    const existing = await this.prismaService.skill_category.findMany({
      select: { name: true },
    });
    const twin = existing.find(
      (c) => normalizeCategory(c.name) === normalizeCategory(name),
    );
    if (twin)
      throw conflict(
        `Cette catégorie existe déjà sous l’intitulé « ${twin.name} ».`,
        'CATEGORY_EXISTS',
      );
    return this.prismaService.skill_category.create({
      data: { name },
      select: SELECT,
    });
  }

  /** Catalogue complet ; `archived_at` non nul : catégorie archivée (lecture seule). */
  findAll() {
    return this.prismaService.skill_category.findMany({
      select: SELECT,
      orderBy: { name: 'asc' },
    });
  }

  async findOne(name: string) {
    const category = await this.prismaService.skill_category.findUnique({
      where: { name },
      select: SELECT,
    });
    if (!category) throw new NotFoundException('Catégorie introuvable');
    return category;
  }

  /** Archivage / désarchivage (seule modification possible : l'identifiant est stable). */
  async update(name: string, dto: UpdateSkillCategoryDto) {
    await this.findOne(name);
    return this.prismaService.skill_category.update({
      where: { name },
      data: { archived_at: dto.archived ? new Date() : null },
      select: SELECT,
    });
  }

  /** Suppression d'une catégorie jamais utilisée ; sinon 409 (l'archiver). */
  async remove(name: string) {
    await this.findOne(name);
    const [tasks, presets, skills, facts] = await Promise.all([
      this.prismaService.task_skill_category.count({
        where: { skill_CATEGORY_NAME: name },
      }),
      this.prismaService.taskpreset_skill_category.count({
        where: { skill_CATEGORY: name },
      }),
      this.prismaService.skill_has_category.count({
        where: { skill_Category_name: name },
      }),
      this.prismaService.achievement_fact.count({
        where: { kind: 'category', ref: name },
      }),
    ]);
    if (tasks + presets + skills + facts > 0)
      throw conflict(
        'Cette catégorie est utilisée par des missions ou des modèles : archivez-la plutôt.',
        'CATEGORY_IN_USE',
      );
    return this.prismaService.$transaction(async (tx) => {
      // Badges de cette catégorie : sans réalisation possible, retirés du catalogue actif
      await tx.badge_definition.updateMany({
        where: { family: 'volunteer_category', ref_key: name },
        data: { status: 'archived', archived_at: new Date() },
      });
      return tx.skill_category.delete({ where: { name }, select: SELECT });
    });
  }
}
