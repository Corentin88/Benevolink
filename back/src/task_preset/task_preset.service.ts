import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { skill_status } from 'prisma/generated/prisma/enums';
import type { Prisma } from 'prisma/generated/prisma/client';
import { CreateTaskPresetDto } from './dto/create-task_preset.dto';
import { presentCategories, resolveCategory } from 'src/task/task-category';

const PRESET_INCLUDE = {
  taskpreset_skill: {
    select: { skill_name: true },
    orderBy: { skill_name: 'asc' },
  },
  taskpreset_skill_category: { select: { skill_CATEGORY: true } },
} satisfies Prisma.task_presetInclude;

type RawPreset = Prisma.task_presetGetPayload<{
  include: typeof PRESET_INCLUDE;
}>;

/** Modèle exposé : compétences du catalogue, catégorie de mission suggérée (6b). */
function present({
  taskpreset_skill,
  taskpreset_skill_category,
  ...preset
}: RawPreset) {
  return {
    ...preset,
    skills: taskpreset_skill.map((s) => s.skill_name),
    ...presentCategories(
      taskpreset_skill_category.map((c) => ({ name: c.skill_CATEGORY })),
    ),
  };
}

/**
 * Modèles de tâches (3d) : les compétences suggérées sont des compétences publiées du
 * catalogue, comme pour les tâches. Catégorie de mission suggérée (6b) : catégorie non
 * archivée ; reprise par la mission créée depuis le modèle (revérifiée à la création).
 */
@Injectable()
export class TaskPresetService {
  constructor(private prismaService: PrismaService) {}

  async create(dto: CreateTaskPresetDto) {
    const skills = await this.resolveSkills(dto.skills ?? []);
    const category = dto.category
      ? await resolveCategory(this.prismaService, dto.category)
      : null;
    const preset = await this.prismaService.task_preset.create({
      data: {
        name: dto.name.trim(),
        status: dto.status,
        type: dto.type,
        number_of_volunteer: dto.number_of_volunteer,
        taskpreset_skill: {
          create: skills.map((skill_name) => ({ skill_name })),
        },
        taskpreset_skill_category: {
          create: category ? [{ skill_CATEGORY: category }] : [],
        },
      },
      include: PRESET_INCLUDE,
    });
    return present(preset);
  }

  async findAll() {
    const presets = await this.prismaService.task_preset.findMany({
      include: PRESET_INCLUDE,
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
    return presets.map(present);
  }

  async findOne(id: number) {
    const preset = await this.prismaService.task_preset.findUnique({
      where: { id },
      include: PRESET_INCLUDE,
    });
    if (!preset) throw new NotFoundException('Modèle de tâche introuvable');
    return present(preset);
  }

  /** Suppression explicite par un admin : archive du modèle retirée avec lui. */
  async remove(id: number) {
    await this.findOne(id);
    await this.prismaService.$transaction([
      this.prismaService.taskpreset_skill_category.deleteMany({
        where: { taskpreset_id: id },
      }),
      this.prismaService.task_preset.delete({ where: { id } }),
    ]);
    return { id, deleted: true };
  }

  private async resolveSkills(names: string[]) {
    const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
    if (unique.length === 0) return [];
    const found = await this.prismaService.skill.findMany({
      where: { name: { in: unique }, status: skill_status.approved },
      select: { name: true },
    });
    if (found.length !== unique.length) {
      const known = new Set(found.map((s) => s.name.toLowerCase()));
      throw new BadRequestException(
        `Compétence inconnue ou non publiée au catalogue : ${unique
          .filter((n) => !known.has(n.toLowerCase()))
          .join(', ')}`,
      );
    }
    return found.map((s) => s.name);
  }
}
