import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  badge_beneficiary,
  event_status,
  organization_status,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { KarmaService } from 'src/karma/karma.service';
import { KARMA_SCALE } from 'src/karma/karma-rules';
import { ReviewService } from 'src/review/review.service';
import { notify, NotificationInput } from 'src/notification/notify';
import { BACKGROUND_TX, readCommitted } from 'src/schedule/transaction';
import { displayName } from 'src/schedule/schedule.service';
import {
  AwardChange,
  catalogSeeds,
  criterionValue,
  FactCounts,
  FactKey,
  factKey,
  organizationEventFacts,
  planAwards,
  toCounts,
  volunteerEventFacts,
} from './badge-rules';
import { classificationOf, freezeIfClosed } from './badge-sync';
import { ensureMissionCategories } from 'src/skill_category/mission-categories';

type Tx = Prisma.TransactionClient;
export interface Owner {
  type: badge_beneficiary;
  id: number;
}
interface EvalOptions {
  now?: Date;
  /** Initialisation / rattrapage de catalogue : aucune notification */
  silent?: boolean;
  /** Évaluer même sans changement de faits (initialisation) */
  force?: boolean;
}
export interface EvalSummary {
  facts: number;
  changes: AwardChange[];
}

export const DEFINITION_SELECT = {
  id: true,
  code: true,
  name: true,
  description: true,
  icon: true,
  family: true,
  criterion: true,
  ref_key: true,
  threshold: true,
  tier: true,
  status: true,
} as const;
export type Definition = Prisma.badge_definitionGetPayload<{
  select: typeof DEFINITION_SELECT;
}>;

/** Libellés d'affichage des catégories de mission (6d.4) : identifiant → libellé corrigé. */
export type CategoryLabels = Map<string, string>;

export async function categoryLabels(
  db: Pick<Prisma.TransactionClient, 'skill_category'>,
): Promise<CategoryLabels> {
  const rows = await db.skill_category.findMany({
    where: { label: { not: null } },
    select: { name: true, label: true },
  });
  return new Map(rows.map((r) => [r.name, r.label!]));
}

const isCategoryFamily = (family: string) => family.endsWith('_category');

/**
 * Libellé de la référence (catégorie : libellé d'affichage, sinon identifiant ; domaine : nom)
 * et nom affiché : un nom généré « <identifiant> — <palier> » suit le libellé corrigé ; un nom
 * modifié par un administrateur est conservé tel quel. Aucune donnée réécrite.
 */
export function displayRef(
  d: { family: string; ref_key: string; name: string },
  labels?: CategoryLabels,
) {
  const label =
    d.ref_key && isCategoryFamily(d.family)
      ? labels?.get(d.ref_key)
      : undefined;
  const generated = `${d.ref_key} — `;
  return {
    refLabel: d.ref_key ? (label ?? d.ref_key) : null,
    name:
      label && d.name.startsWith(generated)
        ? `${label} — ${d.name.slice(generated.length)}`
        : d.name,
  };
}

export const presentDefinition = (d: Definition, labels?: CategoryLabels) => ({
  code: d.code,
  ...displayRef(d, labels),
  description: d.description,
  icon: d.icon,
  family: d.family,
  criterion: d.criterion,
  refKey: d.ref_key || null,
  threshold: d.threshold,
  tier: d.tier,
});

/** Rejet volontaire d'une transaction de simulation (initialisation sans `--apply`). */
class DryRunRollback extends Error {
  constructor(readonly payload: unknown) {
    super('dry-run');
  }
}

/**
 * Moteur de badges (lot 6b). Les badges sont calculés côté serveur depuis des faits de
 * progression (`achievement_fact`) eux-mêmes déduits des faits validés du lot 4 (mêmes règles
 * que le karma 6a), puis comparés au catalogue (`badge_definition`, critères fermés).
 *
 * Bénévole : réconcilié DANS la transaction du pointage (verrou `user`, déjà pris pour le
 * karma). Association : file persistante `badge_sync` (demandée avec `karma_sync`), traitée
 * après validation puis à chaque passage du cycle de vie ; verrou `organization`.
 * Idempotent (unicités en base + plan d'écart), aucune double attribution, aucune notification
 * en double (clé de déduplication par badge).
 */
@Injectable()
export class BadgeService {
  private readonly logger = new Logger(BadgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly karma: KarmaService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Catalogue
  // ---------------------------------------------------------------------------------------------

  /**
   * Crée les définitions manquantes pour le référentiel courant (badges généraux, paliers par
   * catégorie et par domaine). Jamais de suppression ni de modification : un badge d'une
   * catégorie disparue reste au catalogue (archivage = décision d'administration, 6d).
   * Les bénéficiaires qui remplissent déjà un nouveau badge le reçoivent sans notification.
   */
  async ensureCatalog(now = new Date()) {
    const [categories, domains, existing] = await Promise.all([
      this.prisma.skill_category.findMany({ select: { name: true } }),
      this.prisma.domain.findMany({ select: { name: true } }),
      this.prisma.badge_definition.findMany({
        select: {
          code: true,
          family: true,
          criterion: true,
          ref_key: true,
          threshold: true,
        },
      }),
    ]);
    // Une définition existante (même archivée ou modifiée par un admin) n'est jamais recréée,
    // ni réactivée : comparaison par code ET par conditions (unicité du catalogue)
    const known = new Set(existing.map((d) => d.code));
    const tuple = (d: {
      family: string;
      criterion: string;
      ref_key: string;
      threshold: number;
    }) => `${d.family}|${d.criterion}|${d.ref_key}|${d.threshold}`;
    const taken = new Set(existing.map(tuple));
    const missing = catalogSeeds(
      categories.map((c) => c.name),
      domains.map((d) => d.name),
    ).filter((s) => !known.has(s.code) && !taken.has(tuple(s)));
    let count = 0;
    if (missing.length > 0)
      count = (
        await this.prisma.badge_definition.createMany({
          // Catalogue vierge (initialisation) : l'init évalue tout, rien à rattraper
          data: missing.map((m) => ({
            ...m,
            reconciled_at: existing.length === 0 ? now : null,
          })),
          skipDuplicates: true,
        })
      ).count;
    await this.reconcilePendingDefinitions(now);
    return count;
  }

  /**
   * File persistante des définitions à rattraper (6d.4) : nouvelles (catalogue automatique ou
   * administration) ou réactivées, `reconciled_at` nul. Rattrapage SILENCIEUX (aucune
   * notification de masse), puis marquage ; un échec laisse la définition en file (reprise au
   * passage suivant du cycle de vie).
   */
  async reconcilePendingDefinitions(now = new Date()) {
    const pending = await this.prisma.badge_definition.findMany({
      where: { reconciled_at: null },
      select: { id: true, code: true, status: true },
      take: 50,
    });
    if (pending.length === 0) return 0;
    const active = pending.filter((d) => d.status === 'active');
    if (active.length)
      await this.catchUp(
        active.map((d) => d.code),
        now,
      );
    await this.prisma.badge_definition.updateMany({
      where: { id: { in: pending.map((d) => d.id) }, reconciled_at: null },
      data: { reconciled_at: now },
    });
    return active.length;
  }

  /** Rattrapage silencieux après l'ajout de définitions (nouvelle catégorie, nouveau domaine). */
  private async catchUp(codes: string[], now: Date) {
    const defs = await this.prisma.badge_definition.findMany({
      where: { code: { in: codes } },
      select: { beneficiary: true, ref_key: true },
    });
    const owners = new Map<string, Owner>();
    for (const d of defs) {
      const rows = await this.prisma.achievement_fact.findMany({
        where: {
          owner_type: d.beneficiary,
          active: true,
          ...(d.ref_key ? { ref: d.ref_key } : {}),
        },
        select: { owner_type: true, owner_id: true },
        distinct: ['owner_type', 'owner_id'],
      });
      for (const r of rows)
        owners.set(`${r.owner_type}:${r.owner_id}`, {
          type: r.owner_type,
          id: r.owner_id,
        });
    }
    for (const owner of owners.values())
      await readCommitted(
        this.prisma,
        async (tx) => {
          if (!(await this.lockOwner(tx, owner))) return;
          await this.evaluate(tx, owner, { now, silent: true });
        },
        BACKGROUND_TX,
      );
  }

  // ---------------------------------------------------------------------------------------------
  // Réconciliation
  // ---------------------------------------------------------------------------------------------

  /**
   * Bénévole × événement, dans la transaction métier (pointage, correction) : verrou du compte
   * (ré-entrant, déjà pris pour le karma), faits relus après le verrou, puis badges.
   * Compte anonymisé : rien.
   */
  async reconcileVolunteerEvent(
    tx: Tx,
    userId: number,
    eventId: number,
    opts: EvalOptions = {},
  ): Promise<EvalSummary> {
    const owner: Owner = { type: 'volunteer', id: userId };
    if (!(await this.lockOwner(tx, owner))) return { facts: 0, changes: [] };
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: { organization_id: true },
    });
    if (!event) return { facts: 0, changes: [] };
    const facts = await tx.karma_event.findMany({
      where: { user_id: userId, slot: { task: { event_id: eventId } } },
      select: {
        id: true,
        user_id: true,
        kind: true,
        status: true,
        assignment_id: true,
        decided_by_id: true,
        slot: { select: { task_id: true } },
      },
    });
    const expected = volunteerEventFacts(
      eventId,
      event.organization_id,
      facts.map(({ slot, ...f }) => ({ ...f, task_id: slot.task_id })),
      await classificationOf(tx, eventId),
    );
    const changed = await this.alignFacts(tx, owner, eventId, expected);
    // Faits inchangés : badges déjà alignés (rattrapage de catalogue : `catchUp`)
    if (!changed && !opts.force) return { facts: 0, changes: [] };
    return { facts: changed, changes: await this.evaluate(tx, owner, opts) };
  }

  /**
   * Association × événement, sous verrou de l'association. Faits seulement si l'événement est
   * RÉALISÉ (clôturé avec une participation validée par un autre que le participant) ;
   * bénévoles distincts = participants validés (un compte anonymisé depuis reste compté).
   */
  private async reconcileOrganizationEventTx(
    tx: Tx,
    eventId: number,
    opts: EvalOptions,
  ): Promise<EvalSummary> {
    const head = await tx.event.findUnique({
      where: { id: eventId },
      select: { organization_id: true },
    });
    if (!head?.organization_id) return { facts: 0, changes: [] };
    const owner: Owner = { type: 'organization', id: head.organization_id };
    // Bénéficiaire inexistant : aucun fait ni attribution
    if (!(await this.lockOwner(tx, owner))) return { facts: 0, changes: [] };
    const event = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { status: true },
    });
    const participants =
      event.status === event_status.end
        ? await tx.$queryRaw<{ user_id: number }[]>`
            SELECT DISTINCT ke.user_id FROM karma_event ke
            JOIN task_slot s ON s.id = ke.slot_id
            JOIN task t ON t.id = s.task_id
            WHERE t.event_id = ${eventId} AND ke.kind = 'participation'
              AND ke.status = 'confirmed'
              AND (ke.decided_by_id IS NULL OR ke.decided_by_id <> ke.user_id)`
        : [];
    const realized = participants.length > 0;
    const expected = organizationEventFacts(
      realized,
      realized
        ? await classificationOf(tx, eventId)
        : { domains: [], taskCategories: {} },
      participants.map((p) => Number(p.user_id)),
    );
    const changed = await this.alignFacts(tx, owner, eventId, expected);
    // Faits inchangés : badges déjà alignés (rattrapage de catalogue : `catchUp`)
    if (!changed && !opts.force) return { facts: 0, changes: [] };
    return { facts: changed, changes: await this.evaluate(tx, owner, opts) };
  }

  /**
   * Verrou du bénéficiaire (ligne `user` ou `organization`, FOR UPDATE) : sérialise faits et
   * attributions d'un même compte. Renvoie false si le compte est anonymisé ou inexistant.
   */
  private async lockOwner(tx: Tx, owner: Owner) {
    if (owner.type === 'volunteer') {
      const row = await this.karma.lockVolunteer(tx, owner.id);
      return !!row && !row.deleted_at;
    }
    const [row] = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM organization WHERE id = ${owner.id} FOR UPDATE`;
    return !!row;
  }

  /** Aligne les faits (bénéficiaire, événement) : création, réactivation, désactivation. */
  private async alignFacts(
    tx: Tx,
    owner: Owner,
    eventId: number,
    expected: FactKey[],
  ) {
    const where = {
      owner_type: owner.type,
      owner_id: owner.id,
      event_id: eventId,
    };
    const rows = await tx.achievement_fact.findMany({
      where,
      select: { id: true, kind: true, ref: true, active: true },
    });
    const want = new Set(expected.map(factKey));
    const have = new Map(rows.map((r) => [factKey(r), r]));
    const create = expected.filter((f) => !have.has(factKey(f)));
    const activate = rows.filter((r) => !r.active && want.has(factKey(r)));
    const deactivate = rows.filter((r) => r.active && !want.has(factKey(r)));
    if (create.length)
      await tx.achievement_fact.createMany({
        data: create.map((f) => ({ ...where, kind: f.kind, ref: f.ref })),
        skipDuplicates: true,
      });
    for (const [list, active] of [
      [activate, true],
      [deactivate, false],
    ] as const)
      if (list.length)
        await tx.achievement_fact.updateMany({
          where: { id: { in: list.map((r) => r.id) } },
          data: { active },
        });
    return create.length + activate.length + deactivate.length;
  }

  private async counts(db: Tx, owner: Owner) {
    const grouped = await db.achievement_fact.groupBy({
      by: ['kind', 'ref'],
      where: { owner_type: owner.type, owner_id: owner.id, active: true },
      _count: { _all: true },
    });
    return toCounts(
      grouped.map((g) => ({ kind: g.kind, ref: g.ref, count: g._count._all })),
    );
  }

  /**
   * Compare compteurs et catalogue, écrit attributions / retraits et journal, puis notifie
   * chaque NOUVELLE obtention (clé `badge:<définition>` : jamais deux fois le même badge).
   */
  private async evaluate(
    tx: Tx,
    owner: Owner,
    { now = new Date(), silent = false }: EvalOptions,
  ): Promise<AwardChange[]> {
    const [definitions, awards, counts] = await Promise.all([
      // Archivés compris : retrait possible après correction, jamais de nouvelle attribution
      tx.badge_definition.findMany({
        where: { beneficiary: owner.type },
        select: DEFINITION_SELECT,
      }),
      tx.badge_award.findMany({
        where: { owner_type: owner.type, owner_id: owner.id },
        select: { id: true, definition_id: true, active: true },
      }),
      this.counts(tx, owner),
    ]);
    const changes = planAwards(definitions, awards, counts);
    if (changes.length === 0) return changes;
    const awardOf = new Map(awards.map((a) => [a.definition_id, a.id]));
    const granted: { awardId: number; definition: Definition }[] = [];
    for (const c of changes) {
      let awardId = awardOf.get(c.definitionId);
      if (c.action === 'grant' && awardId === undefined)
        awardId = (
          await tx.badge_award.create({
            data: {
              definition_id: c.definitionId,
              owner_type: owner.type,
              owner_id: owner.id,
              first_awarded_at: now,
              awarded_at: now,
            },
            select: { id: true },
          })
        ).id;
      else
        await tx.badge_award.update({
          where: { id: awardId },
          data:
            c.action === 'grant'
              ? { active: true, awarded_at: now, revoked_at: null }
              : { active: false, revoked_at: now },
        });
      await tx.badge_award_log.create({
        data: {
          award_id: awardId!,
          action: c.action,
          count: c.count,
          initial: silent,
          created_at: now,
        },
      });
      if (c.action === 'grant')
        granted.push({
          awardId: awardId!,
          definition: definitions.find((d) => d.id === c.definitionId)!,
        });
    }
    if (!silent && granted.length)
      await notify(tx, await this.notifications(tx, owner, granted));
    return changes;
  }

  private async notifications(
    tx: Tx,
    owner: Owner,
    granted: { awardId: number; definition: Definition }[],
  ): Promise<NotificationInput[]> {
    const labels = await categoryLabels(tx);
    if (owner.type === 'volunteer')
      return granted.map(({ awardId, definition: d }) => ({
        userId: owner.id,
        kind: 'badge_awarded',
        title: `Nouveau badge : ${displayRef(d, labels).name}`,
        body: d.description,
        link: '/mon-engagement/badges',
        resourceType: 'badge',
        resourceId: awardId,
        eventId: null,
        dedupeKey: `badge:${d.id}`,
      }));
    const org = await tx.organization.findUnique({
      where: { id: owner.id },
      select: {
        name: true,
        user: { select: { id: true, deleted_at: true } },
        organization_manager: {
          select: { user: { select: { id: true, deleted_at: true } } },
        },
      },
    });
    if (!org) return [];
    const team = [
      ...new Set(
        [org.user, ...org.organization_manager.map((m) => m.user)]
          .filter((u) => !u.deleted_at)
          .map((u) => u.id),
      ),
    ];
    return team.flatMap((userId) =>
      granted.map(({ awardId, definition: d }) => ({
        userId,
        kind: 'badge_awarded' as const,
        title: `Nouveau badge pour ${org.name} : ${displayRef(d, labels).name}`,
        body: d.description,
        link: `/club/${owner.id}/gestion/reputation/badges`,
        resourceType: 'organization_badge',
        resourceId: awardId,
        eventId: null,
        dedupeKey: `badge-org:${owner.id}:${d.id}`,
      })),
    );
  }

  // ---------------------------------------------------------------------------------------------
  // File persistante (association puis bénévoles de l'événement)
  // ---------------------------------------------------------------------------------------------

  /**
   * Traite la demande d'un événement : classification figée si clos, badges de l'association,
   * puis de chaque participant (une transaction chacun, verrou du compte). Soldée seulement si
   * aucune nouvelle demande n'est arrivée entre-temps. Échec ou arrêt : reprise au passage
   * suivant (1, 2, 4… 60 min), jamais perdue ; tout est idempotent.
   */
  async processEventSync(eventId: number, now = new Date()) {
    try {
      // Arrière-plan : délai étendu (classification, faits, attributions, avis d'équipe)
      const version = await readCommitted(
        this.prisma,
        async (tx) => {
          const sync = await tx.badge_sync.findUnique({
            where: { event_id: eventId },
            select: { requested_version: true, next_attempt_at: true },
          });
          if (!sync?.next_attempt_at) return null;
          await freezeIfClosed(tx, eventId, now);
          await this.reconcileOrganizationEventTx(tx, eventId, { now });
          return sync.requested_version;
        },
        BACKGROUND_TX,
      );
      if (version === null) return false;
      const participants = await this.prisma.karma_event.findMany({
        where: {
          kind: 'participation',
          slot: { task: { event_id: eventId } },
          user: { deleted_at: null },
        },
        select: { user_id: true },
        distinct: ['user_id'],
      });
      for (const p of participants)
        await readCommitted(
          this.prisma,
          (tx) => this.reconcileVolunteerEvent(tx, p.user_id, eventId, { now }),
          BACKGROUND_TX,
        );
      await this.prisma.badge_sync.updateMany({
        where: { event_id: eventId, requested_version: version },
        data: {
          processed_version: version,
          processed_at: now,
          next_attempt_at: null,
          attempts: 0,
          last_error: null,
        },
      });
      return true;
    } catch (error) {
      this.logger.error(
        `Badges non réévalués (événement ${eventId}), nouvel essai différé`,
        error,
      );
      const row = await this.prisma.badge_sync.findUnique({
        where: { event_id: eventId },
        select: { attempts: true },
      });
      const attempts = (row?.attempts ?? 0) + 1;
      await this.prisma.badge_sync.updateMany({
        where: { event_id: eventId, next_attempt_at: { not: null } },
        data: {
          attempts,
          next_attempt_at: new Date(
            now.getTime() + Math.min(2 ** (attempts - 1), 60) * 60_000,
          ),
          last_error: (error instanceof Error ? error.name : 'Error').slice(
            0,
            100,
          ),
        },
      });
      return false;
    }
  }

  /** Passage périodique (cycle de vie, chaque minute) : catalogue puis demandes dues. */
  async processPendingEventSyncs(now = new Date(), limit = 50) {
    await this.ensureCatalog(now);
    const due = await this.prisma.badge_sync.findMany({
      where: { next_attempt_at: { lte: now } },
      orderBy: { next_attempt_at: 'asc' },
      take: limit,
      select: { event_id: true },
    });
    let done = 0;
    for (const d of due)
      if (await this.processEventSync(d.event_id, now)) done++;
    return done;
  }

  /** Après validation de la transaction métier : traitement immédiat (sinon passage suivant). */
  async processEventSyncSafely(eventId: number) {
    try {
      await this.processEventSync(eventId);
    } catch (error) {
      this.logger.error(`File badge_sync (événement ${eventId})`, error);
    }
  }

  /**
   * Initialisation (script `badge-init.cli.ts`) : catégories de mission manquantes, catalogue
   * des badges, classification figée des
   * événements clos, faits et badges de tous les bénévoles ayant une participation et de toutes
   * les associations ayant un événement clos. SANS notification. Idempotent. `dryRun` : tout
   * est calculé dans une transaction annulée à la fin.
   */
  async initialize(dryRun: boolean, now = new Date()) {
    const run = async (tx: Tx) => {
      // Catalogue des catégories de mission (idempotent, sans doublon d'intitulé équivalent)
      const categoriesCreated = await ensureMissionCategories(tx);
      const before = await tx.badge_definition.count();
      const [categories, domains] = await Promise.all([
        tx.skill_category.findMany({ select: { name: true } }),
        tx.domain.findMany({ select: { name: true } }),
      ]);
      await tx.badge_definition.createMany({
        data: catalogSeeds(
          categories.map((c) => c.name),
          domains.map((d) => d.name),
        ),
        skipDuplicates: true,
      });
      const definitionsCreated = (await tx.badge_definition.count()) - before;
      const closed = await tx.event.findMany({
        where: { status: { in: [event_status.end, event_status.cancelled] } },
        select: { id: true },
      });
      let frozen = 0;
      for (const e of closed) if (await freezeIfClosed(tx, e.id, now)) frozen++;
      const pairs = await tx.karma_event.findMany({
        where: { kind: 'participation', user: { deleted_at: null } },
        select: {
          user_id: true,
          slot: { select: { task: { select: { event_id: true } } } },
        },
      });
      const unique = [
        ...new Map(
          pairs.map((p) => [
            `${p.user_id}:${p.slot.task.event_id}`,
            [p.user_id, p.slot.task.event_id] as const,
          ]),
        ).values(),
      ];
      const changes: { owner: badge_beneficiary; action: string }[] = [];
      let facts = 0;
      for (const [userId, eventId] of unique) {
        const r = await this.reconcileVolunteerEvent(tx, userId, eventId, {
          now,
          silent: true,
          force: true,
        });
        facts += r.facts;
        changes.push(
          ...r.changes.map((c) => ({ owner: 'volunteer' as const, ...c })),
        );
      }
      for (const e of closed) {
        const r = await this.reconcileOrganizationEventTx(tx, e.id, {
          now,
          silent: true,
          force: true,
        });
        facts += r.facts;
        changes.push(
          ...r.changes.map((c) => ({ owner: 'organization' as const, ...c })),
        );
      }
      const summary = {
        dryRun,
        categoriesCreated,
        definitionsCreated,
        closedEvents: closed.length,
        snapshotsFrozen: frozen,
        volunteerPairs: unique.length,
        factsWritten: facts,
        awards: changes.reduce<Record<string, number>>((acc, c) => {
          const key = `${c.owner}/${c.action}`;
          acc[key] = (acc[key] ?? 0) + 1;
          return acc;
        }, {}),
      };
      if (dryRun) throw new DryRunRollback(summary);
      return summary;
    };
    try {
      return await this.prisma.$transaction(run, {
        isolationLevel: 'ReadCommitted',
        timeout: 300_000,
        maxWait: 10_000,
      });
    } catch (error) {
      if (error instanceof DryRunRollback)
        return error.payload as Awaited<ReturnType<typeof run>>;
      throw error;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Consultation
  // ---------------------------------------------------------------------------------------------

  /** Catalogue actif (aucune donnée personnelle). */
  async catalog() {
    const rows = await this.prisma.badge_definition.findMany({
      where: { status: 'active' },
      orderBy: [
        { beneficiary: 'asc' },
        { family: 'asc' },
        { ref_key: 'asc' },
        { threshold: 'asc' },
      ],
      select: { ...DEFINITION_SELECT, beneficiary: true },
    });
    const labels = await categoryLabels(this.prisma);
    return rows.map((d) => ({
      ...presentDefinition(d, labels),
      beneficiary: d.beneficiary,
    }));
  }

  /** Badges obtenus (en vigueur), badges archivés compris : acquis. */
  private async earned(owner: Owner) {
    const labels = await categoryLabels(this.prisma);
    const rows = await this.prisma.badge_award.findMany({
      where: { owner_type: owner.type, owner_id: owner.id, active: true },
      orderBy: { awarded_at: 'desc' },
      select: {
        first_awarded_at: true,
        awarded_at: true,
        definition: { select: DEFINITION_SELECT },
      },
    });
    return rows.map((r) => ({
      ...presentDefinition(r.definition, labels),
      archived: r.definition.status === 'archived',
      firstAwardedAt: r.first_awarded_at,
      awardedAt: r.awarded_at,
    }));
  }

  /**
   * Progression : une piste par (famille, critère, référence), définitions actives triées par
   * seuil ; meilleur palier obtenu et prochain palier avec ce qui reste à faire.
   */
  private async progress(owner: Owner) {
    const [definitions, awards, counts, labels] = await Promise.all([
      this.prisma.badge_definition.findMany({
        where: { beneficiary: owner.type, status: 'active' },
        orderBy: [{ family: 'asc' }, { ref_key: 'asc' }, { threshold: 'asc' }],
        select: DEFINITION_SELECT,
      }),
      this.prisma.badge_award.findMany({
        where: { owner_type: owner.type, owner_id: owner.id, active: true },
        select: { definition_id: true },
      }),
      this.counts(this.prisma as unknown as Tx, owner),
      categoryLabels(this.prisma),
    ]);
    return tracks(
      definitions,
      new Set(awards.map((a) => a.definition_id)),
      counts,
      labels,
    );
  }

  async mine(user: AuthUser) {
    const owner: Owner = { type: 'volunteer', id: user.userId };
    const [earned, progress] = await Promise.all([
      this.earned(owner),
      this.progress(owner),
    ]);
    return { earned, progress };
  }

  /**
   * Badges d'une association : visibles comme sa fiche publique (active, ou équipe / admin) ;
   * progression réservée à son équipe et aux admins. Indépendants des membres (un transfert de
   * propriété ne les modifie pas).
   */
  async organizationBadges(organizationId: number, user: AuthUser) {
    const manager = await this.assertOrganizationVisible(organizationId, user);
    const owner: Owner = { type: 'organization', id: organizationId };
    return {
      organizationId,
      earned: await this.earned(owner),
      progress: manager ? await this.progress(owner) : null,
    };
  }

  /**
   * Visibilité d'une association comme sa fiche publique : active pour tous, sinon équipe et
   * admins seulement (404 sinon, aucune fuite d'existence). Renvoie « peut gérer ».
   */
  private async assertOrganizationVisible(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: ResourceAccessService.organizationAccessSelect(user),
    });
    const manager =
      !!organization && this.resourceAccess.canManage(organization, user);
    if (
      !organization ||
      (organization.status !== organization_status.active && !manager)
    )
      throw new NotFoundException('Association introuvable');
    return manager;
  }

  /**
   * Réputation publique d'une association (lot 6d.2), en une requête : karma (solde seul,
   * jamais l'historique), compteurs des faits validés (événements réalisés, bénévoles
   * distincts : mêmes faits que les badges), badges obtenus, agrégats des avis publiés.
   * Aucune progression, aucun signalement, aucune identité. Visible comme la fiche.
   */
  async organizationReputation(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    await this.assertOrganizationVisible(organizationId, user);
    const owner: Owner = { type: 'organization', id: organizationId };
    const [account, counts, earned, summaries] = await Promise.all([
      this.prisma.karma_account.findUnique({
        where: { organization_id: organizationId },
        select: { balance: true },
      }),
      this.counts(this.prisma as unknown as Tx, owner),
      this.earned(owner),
      ReviewService.summaries(this.prisma, 'organization_review', [
        organizationId,
      ]),
    ]);
    return {
      organizationId,
      karma: {
        balance: account?.balance ?? KARMA_SCALE.initial,
        scale: {
          initial: KARMA_SCALE.initial,
          min: KARMA_SCALE.min,
          max: KARMA_SCALE.max,
        },
      },
      stats: {
        realizedEvents: criterionValue('realized_events', '', counts),
        distinctVolunteers: criterionValue('distinct_volunteers', '', counts),
      },
      badges: earned.map(({ firstAwardedAt: _f, ...b }) => b),
      reviews: summaries.get(organizationId)!,
    };
  }

  /**
   * Contexte d'événement : équipe de l'événement ET bénévole candidat ou affecté à CET événement,
   * compte non supprimé ; 404 sinon (aucun annuaire, aucune fuite d'existence).
   */
  private async assertVolunteerInEvent(
    eventId: number,
    volunteerId: number,
    user: AuthUser,
  ) {
    await this.resourceAccess.assertCanManageEvent(
      eventId,
      user,
      'applications',
    );
    const [application, assignment, account] = await Promise.all([
      this.prisma.user_apply_task.findFirst({
        where: { user_id: volunteerId, task: { event_id: eventId } },
        select: { user_id: true },
      }),
      this.prisma.task_assign.findFirst({
        where: { user_id: volunteerId, task: { event_id: eventId } },
        select: { id: true },
      }),
      this.prisma.user.findUnique({
        where: { id: volunteerId },
        select: { deleted_at: true },
      }),
    ]);
    if ((!application && !assignment) || !account || account.deleted_at)
      throw new NotFoundException('Bénévole introuvable pour cet événement');
  }

  /**
   * Profil d'un bénévole pour l'équipe d'un événement où il est candidat ou affecté (lot 6d.3) :
   * nom, photo, présentation, compétences, domaines, karma (nombre seul), statistiques de
   * participations validées, badges obtenus, agrégat des avis publiés. Jamais de coordonnées,
   * d'historique de karma, de motif, de justificatif, de progression ni de signalement.
   */
  async volunteerProfileInEvent(
    eventId: number,
    volunteerId: number,
    user: AuthUser,
  ) {
    await this.assertVolunteerInEvent(eventId, volunteerId, user);
    const owner: Owner = { type: 'volunteer', id: volunteerId };
    const [account, counts, earned, summaries, scores] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: volunteerId },
        select: {
          id: true,
          deleted_at: true,
          profil: {
            select: {
              first_name: true,
              last_name: true,
              description: true,
              profil_picture: true,
            },
          },
          user_skill: {
            orderBy: { skill_name: 'asc' },
            select: { skill_name: true },
          },
          user_domain: {
            orderBy: { domain_name: 'asc' },
            select: { domain_name: true },
          },
        },
      }),
      this.counts(this.prisma as unknown as Tx, owner),
      this.earned(owner),
      ReviewService.summaries(this.prisma, 'volunteer_review', [volunteerId]),
      this.karma.scoresOf([{ id: volunteerId, deleted_at: null }]),
    ]);
    const profil = account.profil[0];
    return {
      eventId,
      volunteer: {
        id: account.id,
        name: displayName(account),
        description: profil?.description ?? null,
        picture: profil?.profil_picture ?? null,
        skills: account.user_skill.map((s) => s.skill_name),
        domains: account.user_domain.map((d) => d.domain_name),
      },
      karma: {
        balance: scores.get(volunteerId) ?? KARMA_SCALE.initial,
        scale: {
          initial: KARMA_SCALE.initial,
          min: KARMA_SCALE.min,
          max: KARMA_SCALE.max,
        },
      },
      stats: {
        realizedEvents: criterionValue('events', '', counts),
        lateReplacements: criterionValue('late_replacements', '', counts),
        distinctCategories: criterionValue('distinct_categories', '', counts),
        distinctDomains: criterionValue('distinct_domains', '', counts),
        distinctOrganizations: criterionValue(
          'distinct_organizations',
          '',
          counts,
        ),
      },
      badges: earned.map(({ firstAwardedAt: _f, ...b }) => b),
      reviews: summaries.get(volunteerId)!,
    };
  }

  /**
   * Badges obtenus d'un bénévole, pour l'équipe d'un événement auquel il a candidaté ou été
   * affecté (contexte de candidature ou de mission). Jamais la progression, l'historique, les
   * faits ni les justificatifs ; aucun annuaire : 404 hors de ce contexte.
   */
  async volunteerInEvent(eventId: number, volunteerId: number, user: AuthUser) {
    await this.assertVolunteerInEvent(eventId, volunteerId, user);
    return {
      volunteerId,
      earned: (await this.earned({ type: 'volunteer', id: volunteerId })).map(
        ({ firstAwardedAt: _f, ...b }) => b,
      ),
    };
  }
}

/** Repère compact d'un badge (liste de candidats) : jamais de date ni de progression. */
export interface BadgeHighlight {
  code: string;
  name: string;
  refLabel: string | null;
  icon: string;
  family: string;
  refKey: string | null;
  threshold: number;
  tier: string | null;
}

/**
 * Lot 6d.3 — repères de réputation d'une liste de bénévoles, en DEUX requêtes groupées (jamais
 * une par candidat) : nombre d'événements à participation validée (faits `participation`,
 * mêmes règles que les badges) et badges obtenus utiles au tri visuel de l'équipe : meilleur
 * badge de participation et badges des catégories de mission demandées (`ref_key` = identifiant
 * stable de la catégorie). Aucune progression, aucune date.
 */
export async function volunteerHighlights(
  db: PrismaService | Tx,
  volunteerIds: number[],
  categories: string[],
) {
  const ids = [...new Set(volunteerIds)];
  const refs = [...new Set(categories)];
  const labels = await categoryLabels(db);
  const [facts, awards] = ids.length
    ? await Promise.all([
        db.achievement_fact.groupBy({
          by: ['owner_id'],
          where: {
            owner_type: 'volunteer',
            owner_id: { in: ids },
            kind: 'participation',
            active: true,
          },
          _count: { _all: true },
        }),
        db.badge_award.findMany({
          where: {
            owner_type: 'volunteer',
            owner_id: { in: ids },
            active: true,
            definition: {
              OR: [
                { family: 'volunteer_general', criterion: 'events' },
                ...(refs.length
                  ? [
                      {
                        family: 'volunteer_category' as const,
                        ref_key: { in: refs },
                      },
                    ]
                  : []),
              ],
            },
          },
          select: { owner_id: true, definition: { select: DEFINITION_SELECT } },
        }),
      ])
    : [[], []];
  const events = new Map(facts.map((f) => [f.owner_id, f._count._all]));
  // Meilleur palier par piste (participation ; chaque catégorie)
  const best = new Map<number, Map<string, Definition>>();
  for (const a of awards) {
    const tracks = best.get(a.owner_id) ?? new Map<string, Definition>();
    const key = `${a.definition.family}|${a.definition.ref_key}`;
    const current = tracks.get(key);
    if (!current || current.threshold < a.definition.threshold)
      tracks.set(key, a.definition);
    best.set(a.owner_id, tracks);
  }
  return new Map(
    ids.map((id) => [
      id,
      {
        realizedEvents: events.get(id) ?? 0,
        badges: [...(best.get(id)?.values() ?? [])].map(
          (d): BadgeHighlight => ({
            code: d.code,
            ...displayRef(d, labels),
            icon: d.icon,
            family: d.family,
            refKey: d.ref_key || null,
            threshold: d.threshold,
            tier: d.tier,
          }),
        ),
      },
    ]),
  );
}

/**
 * Repères d'un candidat pour UNE mission : meilleur badge de participation et badges des
 * catégories de cette mission seulement. Nouveau bénévole = 0 et aucun badge (jamais bloquant).
 */
export function relevantExperience(
  highlight: { realizedEvents: number; badges: BadgeHighlight[] } | undefined,
  categories: string[],
) {
  return {
    realizedEvents: highlight?.realizedEvents ?? 0,
    badges: (highlight?.badges ?? []).filter(
      (b) =>
        b.family === 'volunteer_general' ||
        (b.refKey !== null && categories.includes(b.refKey)),
    ),
  };
}

/** Pistes de progression (exportée pour les tests). */
export function tracks(
  definitions: Definition[],
  earnedIds: Set<number>,
  counts: FactCounts,
  labels?: CategoryLabels,
) {
  const groups = new Map<string, Definition[]>();
  for (const d of definitions) {
    const key = `${d.family}|${d.criterion}|${d.ref_key}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort((a, b) => a.threshold - b.threshold);
    const head = sorted[0];
    const current = criterionValue(head.criterion, head.ref_key, counts);
    const best = [...sorted].reverse().find((d) => earnedIds.has(d.id)) ?? null;
    const next =
      sorted.find((d) => !earnedIds.has(d.id) && d.threshold > current) ??
      sorted.find((d) => !earnedIds.has(d.id)) ??
      null;
    return {
      family: head.family,
      criterion: head.criterion,
      refKey: head.ref_key || null,
      refLabel: displayRef(head, labels).refLabel,
      current,
      best: best ? presentDefinition(best, labels) : null,
      next: next
        ? {
            ...presentDefinition(next, labels),
            remaining: Math.max(next.threshold - current, 0),
          }
        : null,
    };
  });
}
