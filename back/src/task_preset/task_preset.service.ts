import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { adminHistory, logAdminAction } from 'src/admin/admin-log';
import { UpdateTaskPresetDto } from './dto/update-task_preset.dto';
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

  async create(dto: CreateTaskPresetDto, admin?: AuthUser) {
    const skills = await this.resolveSkills(dto.skills ?? []);
    const category = dto.category
      ? await resolveCategory(this.prismaService, dto.category)
      : null;
    const preset = await this.prismaService.task_preset.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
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
    if (admin)
      await logAdminAction(this.prismaService, {
        actorId: admin.userId,
        entity: 'task_preset',
        key: preset.id,
        action: 'create',
        details: { name: preset.name },
      });
    return present(preset);
  }

  /**
   * Modèles proposés aux organisateurs : non archivés ; une catégorie suggérée archivée n'est
   * plus proposée (jamais de nouvelle classification dans une catégorie archivée).
   */
  async findAll() {
    const [presets, archived] = await Promise.all([
      this.prismaService.task_preset.findMany({
        where: { archived_at: null },
        include: PRESET_INCLUDE,
        orderBy: [{ type: 'asc' }, { name: 'asc' }],
      }),
      this.prismaService.skill_category.findMany({
        where: { archived_at: { not: null } },
        select: { name: true },
      }),
    ]);
    const off = new Set(archived.map((c) => c.name));
    return presets.map((p) => {
      const view = present(p);
      return view.category && off.has(view.category)
        ? { ...view, category: null }
        : view;
    });
  }

  /** Administration : tous les modèles, archivés compris. */
  async adminList() {
    const presets = await this.prismaService.task_preset.findMany({
      include: PRESET_INCLUDE,
      orderBy: [{ archived_at: 'asc' }, { type: 'asc' }, { name: 'asc' }],
    });
    return presets.map(present);
  }

  async history(id: number) {
    await this.findOne(id);
    return adminHistory(this.prismaService, 'task_preset', id);
  }

  /**
   * Modification (admin), verrou optimiste `version`, journalisée. Les missions déjà créées ne
   * changent pas : elles ont copié les champs du modèle à leur création.
   */
  async update(id: number, dto: UpdateTaskPresetDto, admin: AuthUser) {
    const skills =
      dto.skills !== undefined ? await this.resolveSkills(dto.skills) : null;
    return this.prismaService.$transaction(async (tx) => {
      const before = await tx.task_preset.findUnique({
        where: { id },
        include: PRESET_INCLUDE,
      });
      if (!before) throw new NotFoundException('Modèle de tâche introuvable');
      const current = present(before);
      let category: string | null | undefined;
      // `category: null` retire la catégorie suggérée (validée comme absente par le DTO)
      const requested = dto.category as string | null | undefined;
      if (requested !== undefined) {
        const wanted = (requested ?? '').trim();
        // Re-sélection de la catégorie actuelle admise même archivée ; nouvelle : non archivée
        category = !wanted
          ? null
          : wanted === current.category
            ? wanted
            : await resolveCategory(tx, wanted);
      }
      const { count } = await tx.task_preset.updateMany({
        where: { id, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description.trim() || null }
            : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.number_of_volunteer !== undefined
            ? { number_of_volunteer: dto.number_of_volunteer }
            : {}),
          ...(dto.archived !== undefined
            ? {
                archived_at: dto.archived
                  ? (before.archived_at ?? new Date())
                  : null,
              }
            : {}),
          version: { increment: 1 },
        },
      });
      if (count === 0)
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Ce modèle a été modifié entre-temps. Rechargez-le.',
          code: 'STALE_PRESET',
        });
      if (skills) {
        await tx.taskpreset_skill.deleteMany({ where: { taskpreset_id: id } });
        if (skills.length)
          await tx.taskpreset_skill.createMany({
            data: skills.map((skill_name) => ({
              taskpreset_id: id,
              skill_name,
            })),
          });
      }
      if (category !== undefined) {
        await tx.taskpreset_skill_category.deleteMany({
          where: { taskpreset_id: id },
        });
        if (category)
          await tx.taskpreset_skill_category.create({
            data: { taskpreset_id: id, skill_CATEGORY: category },
          });
      }
      const after = present(
        await tx.task_preset.findUniqueOrThrow({
          where: { id },
          include: PRESET_INCLUDE,
        }),
      );
      await logAdminAction(tx, {
        actorId: admin.userId,
        entity: 'task_preset',
        key: id,
        action:
          dto.archived === true
            ? 'archive'
            : dto.archived === false
              ? 'reactivate'
              : 'update',
        details: {
          before: {
            name: current.name,
            category: current.category,
            skills: current.skills,
            archived: !!before.archived_at,
          },
          after: {
            name: after.name,
            category: after.category,
            skills: after.skills,
            archived: !!after.archived_at,
          },
        },
      });
      return after;
    });
  }

  async findOne(id: number) {
    const preset = await this.prismaService.task_preset.findUnique({
      where: { id },
      include: PRESET_INCLUDE,
    });
    if (!preset) throw new NotFoundException('Modèle de tâche introuvable');
    return present(preset);
  }

  /**
   * Suppression explicite par un admin. Aucune mission ne référence un modèle (copie à la
   * création) : rien d'historique n'est perdu ; l'action est journalisée.
   */
  async remove(id: number, admin?: AuthUser) {
    const preset = await this.findOne(id);
    await this.prismaService.$transaction(async (tx) => {
      await tx.taskpreset_skill_category.deleteMany({
        where: { taskpreset_id: id },
      });
      await tx.task_preset.delete({ where: { id } });
      if (admin)
        await logAdminAction(tx, {
          actorId: admin.userId,
          entity: 'task_preset',
          key: id,
          action: 'delete',
          details: { name: preset.name },
        });
    });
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
