import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import type { AuthUser } from 'src/auth/access/resource-access.service';
import { adminHistory, logAdminAction } from 'src/admin/admin-log';
import { KARMA_SCALE } from 'src/karma/karma-rules';
import { readCommitted } from 'src/schedule/transaction';
import {
  adminBadgeCode,
  BADGE_ICONS,
  FAMILY_RULES,
  TIERS,
} from './badge-rules';
import { BadgeService, categoryLabels, displayRef } from './badge.service';
import type {
  BadgeListQueryDto,
  CreateBadgeDto,
  UpdateBadgeDto,
} from './dto/badge-admin.dto';

const conflict = (message: string, code: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', message, code });
const invalid = (message: string, code: string) =>
  new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message,
    code,
  });

const SELECT = {
  id: true,
  code: true,
  beneficiary: true,
  family: true,
  criterion: true,
  ref_key: true,
  threshold: true,
  tier: true,
  name: true,
  description: true,
  icon: true,
  status: true,
  version: true,
  created_at: true,
  archived_at: true,
  reconciled_at: true,
} as const;
type Row = Prisma.badge_definitionGetPayload<{ select: typeof SELECT }>;

/**
 * Administration du catalogue des badges (lot 6d.4). Conditions (famille, critère, référence,
 * seuil) figées à la création : les modifier = nouvelle définition + archivage de l'ancienne.
 * Textes et icône modifiables. Aucune attribution manuelle ; nouvelles définitions et
 * réactivations rattrapées SILENCIEUSEMENT par la file persistante (`reconciled_at`). Toute
 * action est journalisée dans la même transaction (`admin_action_log`).
 */
@Injectable()
export class BadgeAdminService {
  private readonly logger = new Logger(BadgeAdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly badges: BadgeService,
  ) {}

  /** Barèmes et ensembles fermés (lecture seule : aucun éditeur de barème en V1). */
  settings() {
    return {
      karma: { ...KARMA_SCALE },
      families: FAMILY_RULES,
      icons: BADGE_ICONS,
      tiers: TIERS,
    };
  }

  async list(query: BadgeListQueryDto) {
    const take = query.limit ?? 20;
    const page = query.page ?? 1;
    const where: Prisma.badge_definitionWhereInput = {
      ...(query.beneficiary ? { beneficiary: query.beneficiary } : {}),
      ...(query.family ? { family: query.family } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q } },
              { code: { contains: query.q } },
              { ref_key: { contains: query.q } },
            ],
          }
        : {}),
    };
    const [total, rows, labels] = await Promise.all([
      this.prisma.badge_definition.count({ where }),
      this.prisma.badge_definition.findMany({
        where,
        orderBy: [
          { beneficiary: 'asc' },
          { family: 'asc' },
          { ref_key: 'asc' },
          { threshold: 'asc' },
          { id: 'asc' },
        ],
        skip: (page - 1) * take,
        take,
        select: SELECT,
      }),
      categoryLabels(this.prisma),
    ]);
    const counts = await this.awardCounts(rows.map((r) => r.id));
    return {
      items: rows.map((r) => this.present(r, labels, counts.get(r.id) ?? 0)),
      total,
      page,
      pageCount: Math.max(Math.ceil(total / take), 1),
    };
  }

  async findOne(id: number) {
    const row = await this.load(id);
    const [labels, counts, history] = await Promise.all([
      categoryLabels(this.prisma),
      this.awardCounts([id]),
      adminHistory(this.prisma, 'badge_definition', id),
    ]);
    return {
      ...this.present(row, labels, counts.get(id) ?? 0),
      history,
    };
  }

  async create(dto: CreateBadgeDto, admin: AuthUser) {
    const rule = FAMILY_RULES[dto.family];
    if (!rule.criteria.includes(dto.criterion))
      throw invalid(
        'Ce critère n’est pas disponible pour cette famille de badges.',
        'BADGE_CRITERION_INVALID',
      );
    this.assertIcon(dto.icon);
    const ref = (dto.refKey ?? '').trim();
    if (!rule.ref && ref)
      throw invalid(
        'Un badge général ne porte ni catégorie ni domaine.',
        'BADGE_REF_INVALID',
      );
    if (rule.ref && !ref)
      throw invalid(
        rule.ref === 'category'
          ? 'Choisissez la catégorie de mission du badge.'
          : 'Choisissez le domaine du badge.',
        'BADGE_REF_REQUIRED',
      );
    if (dto.replacesId && !dto.replacesVersion)
      throw invalid(
        'Version de la définition remplacée requise.',
        'VERSION_REQUIRED',
      );
    const data = {
      beneficiary: rule.beneficiary,
      family: dto.family,
      criterion: dto.criterion,
      ref_key: ref,
      threshold: dto.threshold,
      tier: dto.tier ?? null,
      name: dto.name,
      description: dto.description,
      icon: dto.icon,
    };
    const created = await readCommitted(this.prisma, async (tx) => {
      await this.assertRefAvailable(tx, rule.ref, ref);
      const twin = await tx.badge_definition.findFirst({
        where: {
          family: data.family,
          criterion: data.criterion,
          ref_key: data.ref_key,
          threshold: data.threshold,
        },
        select: { code: true, status: true },
      });
      if (twin)
        throw conflict(
          `Une définition aux mêmes conditions existe déjà (« ${twin.code} », ${
            twin.status === 'archived' ? 'archivée : réactivez-la' : 'active'
          }).`,
          'BADGE_CONDITIONS_EXIST',
        );
      if (dto.replacesId) {
        const old = await tx.badge_definition.findUnique({
          where: { id: dto.replacesId },
          select: { family: true, beneficiary: true },
        });
        if (!old) throw new NotFoundException('Badge remplacé introuvable');
        if (old.beneficiary !== data.beneficiary)
          throw invalid(
            'La nouvelle version doit concerner le même type de bénéficiaire.',
            'BADGE_REPLACEMENT_INVALID',
          );
        await this.transition(
          tx,
          dto.replacesId,
          dto.replacesVersion!,
          'archived',
        );
      }
      const row = await tx.badge_definition.create({
        data: { ...data, code: adminBadgeCode(data), reconciled_at: null },
        select: SELECT,
      });
      await logAdminAction(tx, {
        actorId: admin.userId,
        entity: 'badge_definition',
        key: row.id,
        action: 'create',
        details: {
          code: row.code,
          ...data,
          replacesId: dto.replacesId ?? null,
        },
      });
      if (dto.replacesId)
        await logAdminAction(tx, {
          actorId: admin.userId,
          entity: 'badge_definition',
          key: dto.replacesId,
          action: 'archive',
          details: { replacedBy: row.id },
        });
      return row;
    });
    this.reconcileLater();
    return this.findOne(created.id);
  }

  async update(id: number, dto: UpdateBadgeDto, admin: AuthUser) {
    this.assertIcon(dto.icon);
    await readCommitted(this.prisma, async (tx) => {
      const before = await this.load(id, tx);
      const { count } = await tx.badge_definition.updateMany({
        where: { id, version: dto.version },
        data: {
          name: dto.name,
          description: dto.description,
          icon: dto.icon,
          version: { increment: 1 },
        },
      });
      if (count === 0) throw this.stale();
      await logAdminAction(tx, {
        actorId: admin.userId,
        entity: 'badge_definition',
        key: id,
        action: 'update_text',
        details: {
          before: {
            name: before.name,
            description: before.description,
            icon: before.icon,
          },
          after: {
            name: dto.name,
            description: dto.description,
            icon: dto.icon,
          },
        },
      });
    });
    return this.findOne(id);
  }

  /** Archivage : plus aucune attribution ; acquis conservés ; retrait encore possible. */
  async archive(id: number, version: number, admin: AuthUser) {
    await readCommitted(this.prisma, async (tx) => {
      await this.transition(tx, id, version, 'archived');
      await logAdminAction(tx, {
        actorId: admin.userId,
        entity: 'badge_definition',
        key: id,
        action: 'archive',
      });
    });
    return this.findOne(id);
  }

  /**
   * Réactivation contrôlée : référence encore disponible, aucune autre définition active aux
   * mêmes conditions ; rattrapage silencieux (aucune notification de masse).
   */
  async reactivate(id: number, version: number, admin: AuthUser) {
    await readCommitted(this.prisma, async (tx) => {
      const row = await this.load(id, tx);
      await this.assertRefAvailable(
        tx,
        FAMILY_RULES[row.family].ref,
        row.ref_key,
      );
      await this.transition(tx, id, version, 'active');
      await logAdminAction(tx, {
        actorId: admin.userId,
        entity: 'badge_definition',
        key: id,
        action: 'reactivate',
      });
    });
    this.reconcileLater();
    return this.findOne(id);
  }

  // ── Interne ──────────────────────────────────────────────────────────────────────────────

  private async transition(
    tx: Prisma.TransactionClient,
    id: number,
    version: number,
    status: 'active' | 'archived',
  ) {
    const row = await this.load(id, tx);
    if (row.status === status)
      throw conflict(
        status === 'archived'
          ? 'Ce badge est déjà archivé.'
          : 'Ce badge est déjà actif.',
        'BADGE_STATUS_UNCHANGED',
      );
    const { count } = await tx.badge_definition.updateMany({
      where: { id, version },
      data:
        status === 'archived'
          ? { status, archived_at: new Date(), version: { increment: 1 } }
          : {
              status,
              archived_at: null,
              reconciled_at: null,
              version: { increment: 1 },
            },
    });
    if (count === 0) throw this.stale();
  }

  private async assertRefAvailable(
    tx: Prisma.TransactionClient,
    kind: 'category' | 'domain' | null,
    ref: string,
  ) {
    if (kind === 'category') {
      const c = await tx.skill_category.findUnique({
        where: { name: ref },
        select: { archived_at: true },
      });
      if (!c || c.archived_at)
        throw invalid(
          'Catégorie de mission inconnue ou archivée.',
          'CATEGORY_UNAVAILABLE',
        );
    }
    if (kind === 'domain') {
      const d = await tx.domain.findUnique({
        where: { name: ref },
        select: { name: true },
      });
      if (!d) throw invalid('Domaine inconnu.', 'DOMAIN_UNAVAILABLE');
    }
  }

  private assertIcon(icon: string) {
    if (!BADGE_ICONS.includes(icon))
      throw invalid('Icône non disponible.', 'BADGE_ICON_INVALID');
  }

  private async load(id: number, db: Prisma.TransactionClient = this.prisma) {
    const row = await db.badge_definition.findUnique({
      where: { id },
      select: SELECT,
    });
    if (!row) throw new NotFoundException('Badge introuvable');
    return row;
  }

  private stale() {
    return conflict(
      'Ce badge a été modifié entre-temps. Rechargez-le.',
      'STALE_BADGE',
    );
  }

  /** Attributions en vigueur par définition (une requête groupée pour la page). */
  private async awardCounts(ids: number[]) {
    if (ids.length === 0) return new Map<number, number>();
    const rows = await this.prisma.badge_award.groupBy({
      by: ['definition_id'],
      where: { definition_id: { in: ids }, active: true },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.definition_id, r._count._all]));
  }

  private present(
    r: Row,
    labels: Awaited<ReturnType<typeof categoryLabels>>,
    awards: number,
  ) {
    return {
      id: r.id,
      code: r.code,
      beneficiary: r.beneficiary,
      family: r.family,
      criterion: r.criterion,
      refKey: r.ref_key || null,
      refLabel: displayRef(r, labels).refLabel,
      /** Nom enregistré (modifiable) ; `displayName` : nom affiché aux utilisateurs */
      name: r.name,
      displayName: displayRef(r, labels).name,
      description: r.description,
      icon: r.icon,
      threshold: r.threshold,
      tier: r.tier,
      status: r.status,
      version: r.version,
      createdAt: r.created_at,
      archivedAt: r.archived_at,
      /** Rattrapage silencieux en attente (nouvelle définition ou réactivation) */
      pendingReconciliation: r.reconciled_at === null && r.status === 'active',
      awards,
    };
  }

  /** Rattrapage après la réponse ; en cas d'échec, la file persistante le reprendra. */
  private reconcileLater() {
    void this.badges
      .reconcilePendingDefinitions()
      .catch((error: unknown) =>
        this.logger.warn(
          `Rattrapage des badges différé : ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
  }
}
