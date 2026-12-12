import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { CreateProfilDto } from './dto/create-profil.dto';
import type { SkillLevelDto } from './dto/profile-interests.dto';
import { SkillService } from 'src/skill/skill.service';
import { cleanSkillName, normalizeSkillName } from 'src/skill/skill-name';
import { UpdateProfilDto } from './dto/update-profil.dto';
import { PrismaService } from 'prisma/prisma.service';
import { profil } from 'prisma/generated/prisma/client';
import { AddressService } from 'src/address/address.service';

@Injectable()
export class ProfilService {
  constructor(
    private prismaService: PrismaService,
    private addressService: AddressService,
    private readonly skillService: SkillService,
  ) {}

  async create(userId: number, createProfilDto: CreateProfilDto) {
    // Vérifie si le profil existe déjà
    const existing = await this.prismaService.profil.findUnique({
      where: { user_id: userId },
    });
    if (existing) {
      throw new ConflictException('Profil already exists');
    }
    // Sépare l'adresse des autres données
    // Photo : téléversement seul (POST /account/avatar) ; une URL transmise est ignorée
    const { address, profil_picture: _url, ...profilData } = createProfilDto;
    let addressId: number | undefined;
    // Si une adresse est fournie, elle est créée en même temps que le profil
    if (address) {
      const createdAddress = await this.addressService.create(address);
      addressId = createdAddress.id;
    }

    return this.prismaService.profil.create({
      data: {
        ...profilData, // Données du profil
        user: { connect: { id: userId } }, // Lien avec l'utilisateur
        ...(addressId && {
          address: { connect: { id: addressId } }, // Lien avec l'adresse si elle existe
        }),
      },
      include: { address: true },
    });
  }

  async findAll(): Promise<profil[]> {
    return this.prismaService.profil.findMany({
      include: { address: true },
    });
  }

  async findOneByOwnerId(userId: number): Promise<profil> {
    const profil = await this.prismaService.profil.findUnique({
      where: { user_id: userId },
      include: { address: true },
    });
    if (!profil) {
      throw new NotFoundException('Profil not found');
    }
    if (profil.user_id !== userId) {
      throw new NotFoundException('Not authorized');
    }
    return profil;
  }

  async update(
    userId: number,
    updateProfilDto: UpdateProfilDto,
  ): Promise<profil> {
    const profil = await this.findOneByOwnerId(userId);

    // Photo : téléversement seul (POST /account/avatar) ; une URL transmise est ignorée
    const { address, profil_picture: _url, ...profilData } = updateProfilDto;
    let newAddressId: number | undefined;

    if (address) {
      if (profil.address_id) {
        // AddressService.update ignore tout id transmis : seule l'adresse du profil est modifiée
        await this.addressService.update(profil.address_id, address);
      } else {
        // Profil créé sans adresse : elle est créée puis rattachée
        newAddressId = (await this.addressService.create(address)).id;
      }
    }

    return this.prismaService.profil.update({
      where: { user_id: userId },
      data: {
        ...profilData,
        ...(newAddressId && { address: { connect: { id: newAddressId } } }),
      },
      include: { address: true },
    });
  }

  // ───────────────────────────── Compétences et domaines d'intérêt ─────────────────────────────

  /** Compétences du compte, avec leur état dans le catalogue (pending : en attente de validation). */
  async findMySkills(userId: number) {
    const rows = await this.prismaService.user_skill.findMany({
      where: { user_id: userId },
      select: {
        skill_name: true,
        level: true,
        skill: { select: { status: true } },
      },
      orderBy: { skill_name: 'asc' },
    });
    return rows.map(({ skill, ...row }) => ({ ...row, status: skill.status }));
  }

  /**
   * Remplace les compétences du compte (BL-PROF-01, facultatives). Une saisie nouvelle est
   * rattachée au profil tout de suite mais créée `pending` (jamais suggérée aux autres) ; une
   * variante d'une compétence existante (casse, accents, ponctuation) réutilise celle-ci.
   * Doublons : première orthographe, dernier niveau. Transaction : jamais d'état partiel.
   */
  async replaceMySkills(userId: number, skills: SkillLevelDto[]) {
    const byKey = new Map<string, SkillLevelDto>();
    for (const skill of skills) {
      const name = cleanSkillName(skill.name);
      const key = normalizeSkillName(name);
      if (!key) throw new BadRequestException('Nom de compétence invalide');
      byKey.set(key, {
        name: byKey.get(key)?.name ?? name,
        level: skill.level,
      });
    }

    await this.prismaService.$transaction(async (tx) => {
      const canonical = await this.skillService.resolveForProfile(
        tx,
        [...byKey.values()].map((s) => s.name),
      );
      await tx.user_skill.deleteMany({ where: { user_id: userId } });
      if (byKey.size) {
        await tx.user_skill.createMany({
          data: [...byKey.entries()].map(([key, s]) => ({
            user_id: userId,
            skill_name: canonical.get(key)!,
            level: s.level ?? null,
          })),
          skipDuplicates: true,
        });
      }
    });
    return this.findMySkills(userId);
  }
  async findMyDomains(userId: number): Promise<string[]> {
    const rows = await this.prismaService.user_domain.findMany({
      where: { user_id: userId },
      select: { domain_name: true },
      orderBy: { domain_name: 'asc' },
    });
    return rows.map((r) => r.domain_name);
  }

  /** Remplace les domaines d'intérêt ; 400 si un domaine n'existe pas dans le catalogue. */
  async replaceMyDomains(userId: number, domains: string[]) {
    const names = [...new Set(domains.map((d) => d.trim()).filter(Boolean))];
    const known = await this.prismaService.domain.findMany({
      where: { name: { in: names } },
      select: { name: true },
    });
    if (known.length !== names.length) {
      throw new BadRequestException('Domaine inconnu');
    }
    await this.prismaService.$transaction([
      this.prismaService.user_domain.deleteMany({ where: { user_id: userId } }),
      this.prismaService.user_domain.createMany({
        data: known.map((d) => ({ user_id: userId, domain_name: d.name })),
      }),
    ]);
    return this.findMyDomains(userId);
  }

  // ───────────────────────────── Historique des missions ─────────────────────────────

  /**
   * Missions réellement affectées au compte (BL-PROF-01) : aucune donnée de démonstration.
   * Les événements repassés en brouillon ne sont plus exposés.
   */
  async findMyMissions(userId: number) {
    const assignments = await this.prismaService.task_assign.findMany({
      where: {
        user_id: userId,
        status: { not: 'cancelled' as const },
        task: { event: { status: { not: 'draft' } } },
      },
      orderBy: { task: { start: 'desc' } },
      take: 100,
      select: {
        created_at: true,
        task: {
          select: {
            id: true,
            name: true,
            start: true,
            end: true,
            status: true,
            event: {
              select: {
                id: true,
                name: true,
                start: true,
                end: true,
                status: true,
                organization: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    const now = Date.now();
    return assignments.map(({ created_at, task }) => ({
      taskId: task.id,
      taskName: task.name,
      taskStatus: task.status,
      start: task.start,
      end: task.end,
      assignedAt: created_at,
      upcoming: task.end.getTime() >= now,
      event: {
        id: task.event.id,
        name: task.event.name,
        status: task.event.status,
      },
      organization: task.event.organization,
    }));
  }
}
