import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { adminHistory, logAdminAction } from 'src/admin/admin-log';
import { readCommitted } from 'src/schedule/transaction';
import { CreateSkillCategoryDto } from './dto/create-skill_category.dto';
import { UpdateSkillCategoryDto } from './dto/update-skill_category.dto';
import { categoryKeys, normalizeCategory } from './mission-categories';

const SELECT = {
  name: true,
  label: true,
  version: true,
  archived_at: true,
} as const;
type Row = Prisma.skill_categoryGetPayload<{ select: typeof SELECT }>;

/** Catégorie exposée : `name` = identifiant stable, `displayName` = libellé affiché. */
const present = (c: Row) => ({ ...c, displayName: c.label ?? c.name });

function conflict(message: string, code: string) {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
  });
}

/**
 * Catalogue des catégories de mission (lots 6b, 6d.4). `name` est l'identifiant stable : jamais
 * renommé (missions, modèles, faits et badges y font référence). Un intitulé se corrige par le
 * libellé d'affichage `label`. Une catégorie utilisée n'est jamais supprimée : elle est archivée
 * (plus sélectionnable, historique conservé). Actions d'administration journalisées.
 */
@Injectable()
export class SkillCategoryService {
  constructor(private prismaService: PrismaService) {}

  /** Intitulés équivalents (identifiant ou libellé, accents, casse, ponctuation) refusés. */
  private async assertNoTwin(
    db: Prisma.TransactionClient,
    text: string,
    except?: string,
  ) {
    const all = await db.skill_category.findMany({ select: SELECT });
    const key = normalizeCategory(text);
    const twin = all.find(
      (c) =>
        c.name !== except &&
        (normalizeCategory(c.name) === key ||
          (c.label !== null && normalizeCategory(c.label) === key)),
    );
    if (twin)
      throw conflict(
        `Cette catégorie existe déjà sous l’intitulé « ${twin.label ?? twin.name} ».`,
        'CATEGORY_EXISTS',
      );
  }

  /**
   * Intitulé déjà réservé (collision sur la clé primaire de `skill_category_key`, y compris
   * entre deux écritures concurrentes) → 409 CATEGORY_EXISTS ; autres erreurs inchangées.
   */
  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw conflict(
          'Une catégorie porte déjà cet intitulé (accents, casse et ponctuation ignorés).',
          'CATEGORY_EXISTS',
        );
      throw error;
    }
  }

  async create(dto: CreateSkillCategoryDto, admin?: AuthUser) {
    const name = dto.name.trim();
    const label = dto.label?.trim() || null;
    return this.guarded(() => this.createTx(name, label, admin));
  }

  private createTx(name: string, label: string | null, admin?: AuthUser) {
    return readCommitted(this.prismaService, async (tx) => {
      await this.assertNoTwin(tx, name);
      if (label && normalizeCategory(label) !== normalizeCategory(name))
        await this.assertNoTwin(tx, label);
      const row = await tx.skill_category.create({
        data: { name, label },
        select: SELECT,
      });
      // Réservation des intitulés : la clé primaire refuse un doublon concurrent
      await tx.skill_category_key.createMany({
        data: categoryKeys(name, label).map((k) => ({
          ...k,
          category_name: name,
        })),
      });
      if (admin)
        await logAdminAction(tx, {
          actorId: admin.userId,
          entity: 'skill_category',
          key: name,
          action: 'create',
          details: { label },
        });
      return present(row);
    });
  }

  /** Catalogue complet ; `archived_at` non nul : catégorie archivée (lecture seule). */
  async findAll() {
    const rows = await this.prismaService.skill_category.findMany({
      select: SELECT,
      orderBy: { name: 'asc' },
    });
    return rows.map(present);
  }

  async findOne(name: string) {
    const category = await this.prismaService.skill_category.findUnique({
      where: { name },
      select: SELECT,
    });
    if (!category) throw new NotFoundException('Catégorie introuvable');
    return present(category);
  }

  /**
   * Administration : catalogue avec ses références (missions, modèles, compétences, faits de
   * progression, badges) en requêtes groupées, pour décider archivage ou suppression.
   */
  async adminList() {
    const [rows, tasks, presets, skills, facts, badges] = await Promise.all([
      this.prismaService.skill_category.findMany({
        select: SELECT,
        orderBy: { name: 'asc' },
      }),
      this.prismaService.task_skill_category.groupBy({
        by: ['skill_CATEGORY_NAME'],
        _count: { _all: true },
      }),
      this.prismaService.taskpreset_skill_category.groupBy({
        by: ['skill_CATEGORY'],
        _count: { _all: true },
      }),
      this.prismaService.skill_has_category.groupBy({
        by: ['skill_Category_name'],
        _count: { _all: true },
      }),
      this.prismaService.achievement_fact.groupBy({
        by: ['ref'],
        where: { kind: 'category' },
        _count: { _all: true },
      }),
      this.prismaService.badge_definition.groupBy({
        by: ['ref_key'],
        where: { family: 'volunteer_category' },
        _count: { _all: true },
      }),
    ]);
    const map = <K extends string>(
      list: ({ _count: { _all: number } } & Record<K, string>)[],
      key: K,
    ) => new Map(list.map((r) => [r[key], r._count._all]));
    const t = map(tasks, 'skill_CATEGORY_NAME');
    const p = map(presets, 'skill_CATEGORY');
    const s = map(skills, 'skill_Category_name');
    const f = map(facts, 'ref');
    const b = map(badges, 'ref_key');
    return rows.map((c) => {
      const usage = {
        tasks: t.get(c.name) ?? 0,
        presets: p.get(c.name) ?? 0,
        skills: s.get(c.name) ?? 0,
        facts: f.get(c.name) ?? 0,
        badges: b.get(c.name) ?? 0,
      };
      return {
        ...present(c),
        usage,
        deletable:
          usage.tasks + usage.presets + usage.skills + usage.facts === 0,
      };
    });
  }

  async history(name: string) {
    await this.findOne(name);
    return adminHistory(this.prismaService, 'skill_category', name);
  }

  /**
   * Libellé d'affichage et/ou archivage, sous verrou optimiste (`version`). L'identifiant ne
   * change jamais ; les badges générés ne sont ni recréés ni réactivés.
   */
  async update(name: string, dto: UpdateSkillCategoryDto, admin?: AuthUser) {
    return this.guarded(() => this.updateTx(name, dto, admin));
  }

  private updateTx(
    name: string,
    dto: UpdateSkillCategoryDto,
    admin?: AuthUser,
  ) {
    return readCommitted(this.prismaService, async (tx) => {
      const before = await tx.skill_category.findUnique({
        where: { name },
        select: SELECT,
      });
      if (!before) throw new NotFoundException('Catégorie introuvable');
      const data: Prisma.skill_categoryUpdateManyMutationInput = {
        version: { increment: 1 },
      };
      if (dto.label !== undefined) {
        const label = dto.label?.trim() || null;
        if (label) await this.assertNoTwin(tx, label, name);
        data.label = label;
        // Réservation du nouveau libellé (l'ancien est libéré) ; identifiant toujours réservé
        await tx.skill_category_key.deleteMany({
          where: { category_name: name, kind: 'label' },
        });
        await tx.skill_category_key.createMany({
          data: categoryKeys(name, label)
            .filter((k) => k.kind === 'label')
            .map((k) => ({ ...k, category_name: name })),
        });
        await tx.skill_category_key.createMany({
          data: categoryKeys(name, null).map((k) => ({
            ...k,
            category_name: name,
          })),
          skipDuplicates: true,
        });
      }
      if (dto.archived !== undefined)
        data.archived_at = dto.archived
          ? (before.archived_at ?? new Date())
          : null;
      const { count } = await tx.skill_category.updateMany({
        where: { name, version: dto.version },
        data,
      });
      if (count === 0)
        throw conflict(
          'Cette catégorie a été modifiée entre-temps. Rechargez-la.',
          'STALE_CATEGORY',
        );
      const after = await tx.skill_category.findUniqueOrThrow({
        where: { name },
        select: SELECT,
      });
      if (admin)
        await logAdminAction(tx, {
          actorId: admin.userId,
          entity: 'skill_category',
          key: name,
          action:
            dto.archived === undefined
              ? 'update_label'
              : dto.archived
                ? 'archive'
                : 'reactivate',
          details: {
            before: { label: before.label, archived: !!before.archived_at },
            after: { label: after.label, archived: !!after.archived_at },
          },
        });
      return present(after);
    });
  }

  /** Suppression d'une catégorie jamais utilisée ; sinon 409 (l'archiver). */
  async remove(name: string, admin?: AuthUser) {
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
    return readCommitted(this.prismaService, async (tx) => {
      // Badges de cette catégorie : sans réalisation possible, retirés du catalogue actif
      await tx.badge_definition.updateMany({
        where: {
          family: 'volunteer_category',
          ref_key: name,
          status: 'active',
        },
        data: { status: 'archived', archived_at: new Date() },
      });
      const row = await tx.skill_category.delete({
        where: { name },
        select: SELECT,
      });
      if (admin)
        await logAdminAction(tx, {
          actorId: admin.userId,
          entity: 'skill_category',
          key: name,
          action: 'delete',
        });
      return present(row);
    });
  }
}
