import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import { skill_status } from 'prisma/generated/prisma/enums';
import { cleanSkillName, normalizeSkillName } from './skill-name';

type Tx = Prisma.TransactionClient | PrismaService;

export interface AdminSkill {
  name: string;
  status: skill_status;
  created_at: Date;
  /** Nombre de profils qui utilisent la compétence */
  usage: number;
}

/**
 * Catalogue des compétences.
 * - Suggestions : compétences `approved` uniquement.
 * - Saisie libre d'un utilisateur : rattachée à son profil tout de suite, créée `pending`
 *   (jamais suggérée aux autres) ; une variante d'une compétence existante (casse, accents,
 *   ponctuation) réutilise celle-ci.
 * - Administration : publier, refuser (reste privée sur les profils qui l'ont), fusionner une
 *   variante dans une compétence existante, ajouter une compétence publiée.
 */
@Injectable()
export class SkillService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: string): Promise<string[]> {
    const q = query.trim().slice(0, 100);
    const skills = await this.prisma.skill.findMany({
      where: {
        status: skill_status.approved,
        ...(q ? { name: { contains: q } } : {}),
      },
      select: { name: true },
      orderBy: { name: 'asc' },
      take: 20,
    });
    return skills.map((s) => s.name);
  }

  /** Renseigne la clé anti-doublons des compétences antérieures au jalon 2d. */
  private async ensureNormalized(tx: Tx) {
    const missing = await tx.skill.findMany({
      where: { normalized_name: null },
      select: { name: true },
    });
    for (const { name } of missing) {
      const key = normalizeSkillName(name);
      const taken = await tx.skill.count({ where: { normalized_name: key } });
      // Variante préexistante d'une même compétence : laissée sans clé (fusion par un admin)
      if (key && !taken) {
        await tx.skill.update({
          where: { name },
          data: { normalized_name: key },
        });
      }
    }
  }

  /**
   * Résout des noms saisis vers les compétences du catalogue (création `pending` si besoin).
   * Renvoie, pour chaque clé normalisée, le nom canonique à utiliser.
   */
  async resolveForProfile(
    tx: Prisma.TransactionClient,
    names: string[],
  ): Promise<Map<string, string>> {
    await this.ensureNormalized(tx);
    const wanted = new Map<string, string>();
    for (const raw of names) {
      const name = cleanSkillName(raw);
      const key = normalizeSkillName(name);
      if (!key) throw new BadRequestException('Nom de compétence invalide');
      if (!wanted.has(key)) wanted.set(key, name);
    }
    const keys = [...wanted.keys()];
    const findExisting = () =>
      tx.skill.findMany({
        where: { normalized_name: { in: keys } },
        select: { name: true, normalized_name: true },
      });
    const existing = await findExisting();
    const known = new Set(existing.map((s) => s.normalized_name));
    const toCreate = keys.filter((k) => !known.has(k));
    if (toCreate.length) {
      // skipDuplicates : création simultanée de la même compétence par deux comptes
      await tx.skill.createMany({
        data: toCreate.map((k) => ({
          name: wanted.get(k)!,
          normalized_name: k,
          status: skill_status.pending,
        })),
        skipDuplicates: true,
      });
    }
    const resolved = toCreate.length ? await findExisting() : existing;
    const result = new Map<string, string>();
    for (const s of resolved) result.set(s.normalized_name!, s.name);
    // Nom déjà pris (collation) par une compétence sans clé : on réutilise ce nom
    for (const k of keys) {
      if (!result.has(k)) {
        const byName = await tx.skill.findUnique({
          where: { name: wanted.get(k)! },
          select: { name: true },
        });
        if (!byName)
          throw new ConflictException('Compétence indisponible, réessayez');
        result.set(k, byName.name);
      }
    }
    return result;
  }

  // ───────────────────────────── Administration ─────────────────────────────

  async adminList(status?: skill_status): Promise<AdminSkill[]> {
    await this.ensureNormalized(this.prisma);
    const skills = await this.prisma.skill.findMany({
      where: status ? { status } : undefined,
      select: {
        name: true,
        status: true,
        created_at: true,
        _count: { select: { user_skill: true } },
      },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
      take: 500,
    });
    return skills.map(({ _count, ...s }) => ({
      ...s,
      usage: _count.user_skill,
    }));
  }

  private async findOrThrow(name: string) {
    const skill = await this.prisma.skill.findUnique({
      where: { name },
      select: { name: true, status: true },
    });
    if (!skill) throw new NotFoundException('Compétence introuvable');
    return skill;
  }

  /** Publier (`approved`) ou refuser (`rejected` : jamais suggérée, conservée sur les profils). */
  async setStatus(name: string, status: skill_status) {
    await this.findOrThrow(name);
    await this.prisma.skill.update({ where: { name }, data: { status } });
    return this.findOrThrow(name);
  }

  /** Ajout direct d'une compétence publiée ; 409 si elle (ou une variante) existe déjà. */
  async createApproved(rawName: string) {
    await this.ensureNormalized(this.prisma);
    const name = cleanSkillName(rawName);
    const key = normalizeSkillName(name);
    if (!key) throw new BadRequestException('Nom de compétence invalide');
    const existing = await this.prisma.skill.findFirst({
      where: { OR: [{ normalized_name: key }, { name }] },
      select: { name: true },
    });
    if (existing) {
      throw new ConflictException(
        `Cette compétence existe déjà (« ${existing.name} »)`,
      );
    }
    await this.prisma.skill.create({
      data: { name, normalized_name: key, status: skill_status.approved },
    });
    return this.findOrThrow(name);
  }

  /**
   * Fusionne une variante dans une compétence cible : les profils sont rattachés à la cible
   * (niveau le plus élevé conservé en cas de doublon), puis la variante est supprimée.
   * Transaction : aucun profil ne perd sa compétence.
   */
  async merge(sourceName: string, targetName: string) {
    if (sourceName.toLowerCase() === targetName.toLowerCase()) {
      throw new BadRequestException('Compétences identiques');
    }
    const [source, target] = await Promise.all([
      this.findOrThrow(sourceName),
      this.findOrThrow(targetName),
    ]);
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.user_skill.findMany({
        where: { skill_name: source.name },
        select: { id: true, user_id: true, level: true },
      });
      for (const row of rows) {
        const existing = await tx.user_skill.findUnique({
          where: {
            user_id_skill_name: {
              user_id: row.user_id,
              skill_name: target.name,
            },
          },
          select: { id: true, level: true },
        });
        if (existing) {
          if ((row.level ?? 0) > (existing.level ?? 0)) {
            await tx.user_skill.update({
              where: { id: existing.id },
              data: { level: row.level },
            });
          }
          await tx.user_skill.delete({ where: { id: row.id } });
        } else {
          await tx.user_skill.update({
            where: { id: row.id },
            data: { skill_name: target.name },
          });
        }
      }
      await tx.skill_has_category.deleteMany({
        where: { skill_name: source.name },
      });
      // Compétences recherchées par les tâches : reportées sur la compétence cible
      const taskRows = await tx.task_skill.findMany({
        where: { skill_name: source.name },
        select: { task_id: true },
      });
      for (const { task_id } of taskRows) {
        await tx.task_skill.upsert({
          where: { task_id_skill_name: { task_id, skill_name: target.name } },
          update: {},
          create: { task_id, skill_name: target.name },
        });
        await tx.task_skill.delete({
          where: { task_id_skill_name: { task_id, skill_name: source.name } },
        });
      }
      const presetRows = await tx.taskpreset_skill.findMany({
        where: { skill_name: source.name },
        select: { taskpreset_id: true },
      });
      for (const { taskpreset_id } of presetRows) {
        await tx.taskpreset_skill.upsert({
          where: {
            taskpreset_id_skill_name: {
              taskpreset_id,
              skill_name: target.name,
            },
          },
          update: {},
          create: { taskpreset_id, skill_name: target.name },
        });
        await tx.taskpreset_skill.delete({
          where: {
            taskpreset_id_skill_name: {
              taskpreset_id,
              skill_name: source.name,
            },
          },
        });
      }
      await tx.skill.delete({ where: { name: source.name } });
    });
    return { merged: source.name, into: target.name };
  }
}
