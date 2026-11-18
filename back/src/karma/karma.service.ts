import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  event_status,
  karma_event_kind,
  karma_event_status,
  karma_origin,
  organization_status,
} from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { readCommitted } from 'src/schedule/transaction';
import {
  ActiveGrant,
  foldBalance,
  KARMA_SCALE,
  KarmaOperation,
  KarmaTarget,
  planOperations,
  targetKey,
  volunteerTargets,
} from './karma-rules';

type Tx = Prisma.TransactionClient;
type Owner = { userId: number } | { organizationId: number };

export const KARMA_PAGE_MAX = 50;

const ENTRY_SELECT = {
  id: true,
  origin: true,
  operation: true,
  amount: true,
  applied: true,
  balance_after: true,
  scale_version: true,
  source_kind: true,
  created_at: true,
  event: { select: { id: true, name: true } },
} as const;

export interface ReconcileSummary {
  written: number;
  entries: {
    origin: karma_origin;
    operation: 'grant' | 'revoke';
    amount: number;
    applied: number;
  }[];
}

/**
 * Moteur de karma (lot 6a). Aucune valeur n'est fournie par le client : les mouvements sont
 * déduits côté serveur des faits métier du lot 4 (`karma_event` confirmés) et de l'état des
 * événements, puis écrits dans un registre en ajout seul (`karma_entry`).
 *
 * Réconciliation idempotente : valeur attendue par origine (cf. `karma-rules.ts`) comparée au
 * registre ; un écart produit une compensation et/ou une attribution, jamais une réécriture.
 *
 * Concurrence : le compte est sérialisé par le verrou de la ligne propriétaire (`user` ou
 * `organization`, FOR UPDATE), pris APRÈS les verrous métier (tâche → créneau → engagement →
 * compte) ; les faits sont relus après le verrou en READ COMMITTED. L'unicité
 * (compte, origine, sujet, rang) garantit en base l'absence de doublon.
 */
@Injectable()
export class KarmaService {
  private readonly logger = new Logger(KarmaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Réconciliation
  // ---------------------------------------------------------------------------------------------

  /**
   * Bénévole × événement, DANS la transaction métier (READ COMMITTED) qui vient de modifier un
   * fait (pointage, examen de désistement). Compte anonymisé : aucun mouvement.
   */
  async reconcileVolunteer(
    tx: Tx,
    userId: number,
    eventId: number,
    dryRun = false,
  ): Promise<ReconcileSummary> {
    const owner = await this.lockVolunteer(tx, userId);
    if (!owner || owner.deleted_at) return { written: 0, entries: [] };
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: { organization_id: true },
    });
    if (!event) return { written: 0, entries: [] };
    const facts = await tx.karma_event.findMany({
      where: { user_id: userId, slot: { task: { event_id: eventId } } },
      select: {
        id: true,
        user_id: true,
        kind: true,
        status: true,
        assignment_id: true,
        decided_by_id: true,
      },
    });
    return this.align(
      tx,
      { userId },
      eventId,
      event.organization_id,
      volunteerTargets(eventId, facts),
      dryRun,
    );
  }

  /**
   * Verrou « compte » du bénévole (ligne `user`, FOR UPDATE). À prendre juste après les verrous
   * métier et AVANT toute écriture qui référence ce compte : une clé étrangère pose un verrou
   * partagé sur la ligne parente, et deux transactions qui le convertiraient ensuite en verrou
   * exclusif s'interbloqueraient. Ré-entrant dans une même transaction.
   */
  async lockVolunteer(tx: Tx, userId: number) {
    const [row] = await tx.$queryRaw<{ deleted_at: Date | null }[]>`
      SELECT deleted_at FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
    return row ?? null;
  }

  /**
   * Demande de réévaluation du karma associatif d'un événement, écrite DANS la transaction
   * métier (pointage, correction, changement de statut) : validée ou annulée avec elle. File
   * persistante `karma_sync` (une ligne par événement, jamais supprimée) : `requested_version`
   * incrémenté à chaque demande, `next_attempt_at` non nul tant qu'elle n'est pas traitée.
   * Survit à un arrêt du serveur ; aucun parcours des événements.
   */
  async requestOrganizationSync(tx: Tx, eventId: number, now = new Date()) {
    await tx.$executeRaw`
      INSERT INTO karma_sync (event_id, requested_version, processed_version, requested_at, next_attempt_at, attempts)
      VALUES (${eventId}, 1, 0, ${now}, ${now}, 0)
      ON DUPLICATE KEY UPDATE requested_version = requested_version + 1,
        requested_at = VALUES(requested_at), next_attempt_at = VALUES(next_attempt_at),
        attempts = 0, last_error = NULL`;
  }

  /**
   * Association × événement, dans la transaction appelante : verrou de l'association, puis
   * +10 si l'événement est clôturé (`end`) avec au moins une participation validée par un autre
   * que le participant (un membre de l'association peut participer) ; sinon 0 (une récompense
   * déjà attribuée est alors compensée). Annulé : jamais de récompense.
   */
  private async reconcileOrganizationEventTx(
    tx: Tx,
    eventId: number,
    dryRun: boolean,
  ): Promise<ReconcileSummary> {
    const head = await tx.event.findUnique({
      where: { id: eventId },
      select: { organization_id: true },
    });
    if (!head?.organization_id) return { written: 0, entries: [] };
    const organizationId = head.organization_id;
    await tx.$queryRaw`SELECT id FROM organization WHERE id = ${organizationId} FOR UPDATE`;
    const event = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { status: true },
    });
    const [proof] =
      event.status === event_status.end
        ? await tx.$queryRaw<{ id: number }[]>`
            SELECT ke.id FROM karma_event ke
            JOIN task_slot s ON s.id = ke.slot_id
            JOIN task t ON t.id = s.task_id
            WHERE t.event_id = ${eventId} AND ke.kind = 'participation'
              AND ke.status = 'confirmed'
              AND (ke.decided_by_id IS NULL OR ke.decided_by_id <> ke.user_id)
            ORDER BY ke.id LIMIT 1`
        : [];
    const targets: KarmaTarget[] = proof
      ? [
          {
            origin: karma_origin.event_completed,
            subjectId: eventId,
            amount: KARMA_SCALE.eventCompleted,
            assignmentId: null,
            sourceId: Number(proof.id),
            sourceKind: karma_event_kind.participation,
          },
        ]
      : [];
    return this.align(
      tx,
      { organizationId },
      eventId,
      organizationId,
      targets,
      dryRun,
    );
  }

  /** Réévaluation directe (initialisation, contrôle), dans sa propre transaction. */
  reconcileOrganizationEvent(eventId: number, dryRun = false) {
    return readCommitted(this.prisma, (tx) =>
      this.reconcileOrganizationEventTx(tx, eventId, dryRun),
    );
  }

  /**
   * Traite la demande en attente d'un événement : verrou de l'association, version lue APRÈS
   * le verrou, réconciliation, puis demande soldée seulement si aucune nouvelle demande n'est
   * arrivée entre-temps (sinon elle reste due). Idempotent ; exécutions concurrentes
   * sérialisées par le verrou. Échec : nouvel essai différé (1, 2, 4… 60 min), jamais perdu.
   */
  async processOrganizationSync(eventId: number, now = new Date()) {
    try {
      return await readCommitted(this.prisma, async (tx) => {
        const head = await tx.event.findUnique({
          where: { id: eventId },
          select: { organization_id: true },
        });
        if (head?.organization_id)
          await tx.$queryRaw`SELECT id FROM organization WHERE id = ${head.organization_id} FOR UPDATE`;
        const sync = await tx.karma_sync.findUnique({
          where: { event_id: eventId },
          select: { requested_version: true, next_attempt_at: true },
        });
        if (!sync?.next_attempt_at) return false;
        await this.reconcileOrganizationEventTx(tx, eventId, false);
        await tx.karma_sync.updateMany({
          where: {
            event_id: eventId,
            requested_version: sync.requested_version,
          },
          data: {
            processed_version: sync.requested_version,
            processed_at: now,
            next_attempt_at: null,
            attempts: 0,
            last_error: null,
          },
        });
        return true;
      });
    } catch (error) {
      this.logger.error(
        `Karma associatif non réconcilié (événement ${eventId}), nouvel essai différé`,
        error,
      );
      const row = await this.prisma.karma_sync.findUnique({
        where: { event_id: eventId },
        select: { attempts: true },
      });
      const attempts = (row?.attempts ?? 0) + 1;
      await this.prisma.karma_sync.updateMany({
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

  /**
   * Passage périodique (au démarrage puis chaque minute) : demandes dues uniquement, par lot
   * (index `next_attempt_at`), sans limite d'ancienneté des événements.
   */
  async processPendingOrganizationSyncs(now = new Date(), limit = 50) {
    const due = await this.prisma.karma_sync.findMany({
      where: { next_attempt_at: { lte: now } },
      orderBy: { next_attempt_at: 'asc' },
      take: limit,
      select: { event_id: true },
    });
    let done = 0;
    for (const d of due)
      if (await this.processOrganizationSync(d.event_id, now)) done++;
    return done;
  }

  /** Après validation de la transaction métier : traitement immédiat (sinon passage suivant). */
  async processOrganizationSyncSafely(eventId: number) {
    try {
      await this.processOrganizationSync(eventId);
    } catch (error) {
      this.logger.error(`File karma_sync (événement ${eventId})`, error);
    }
  }

  /**
   * Score de karma de bénévoles (nombre seul, jamais l'historique ni les motifs), pour les
   * vues de l'équipe déjà autorisées (candidatures reçues, suivi des missions). Compte
   * anonymisé : null.
   */
  async scoresOf(users: { id: number; deleted_at: Date | null }[]) {
    const ids = [...new Set(users.map((u) => u.id))];
    const accounts = ids.length
      ? await this.prisma.karma_account.findMany({
          where: { user_id: { in: ids } },
          select: { user_id: true, balance: true },
        })
      : [];
    const balance = new Map(accounts.map((a) => [a.user_id!, a.balance]));
    return new Map(
      users.map((u) => [
        u.id,
        u.deleted_at ? null : (balance.get(u.id) ?? KARMA_SCALE.initial),
      ]),
    );
  }

  /**
   * Initialisation / contrôle (script `karma-init.cli.ts`) : réconcilie tous les couples
   * (bénévole, événement) ayant un fait confirmé, puis tous les événements clôturés. Idempotent :
   * une seconde exécution n'écrit rien. `dryRun` : calcule sans écrire.
   */
  async reconcileAll(dryRun: boolean) {
    const pairs = await this.prisma.karma_event.findMany({
      where: { status: karma_event_status.confirmed },
      select: {
        user_id: true,
        slot: { select: { task: { select: { event_id: true } } } },
      },
    });
    const unique = [
      ...new Map(
        pairs.map((p) => [
          `${p.user_id}:${p.slot.task.event_id}`,
          { userId: p.user_id, eventId: p.slot.task.event_id },
        ]),
      ).values(),
    ];
    const volunteer: ReconcileSummary[] = [];
    for (const p of unique)
      volunteer.push(
        await readCommitted(this.prisma, (tx) =>
          this.reconcileVolunteer(tx, p.userId, p.eventId, dryRun),
        ),
      );
    const ended = await this.prisma.event.findMany({
      where: { status: event_status.end },
      select: { id: true },
    });
    const organization: ReconcileSummary[] = [];
    for (const e of ended)
      organization.push(await this.reconcileOrganizationEvent(e.id, dryRun));
    const flat = (list: ReconcileSummary[]) => list.flatMap((s) => s.entries);
    return {
      dryRun,
      volunteerPairs: unique.length,
      endedEvents: ended.length,
      volunteerEntries: flat(volunteer),
      organizationEntries: flat(organization),
    };
  }

  /** Aligne le registre d'un compte sur les valeurs attendues pour un événement. */
  private async align(
    tx: Tx,
    owner: Owner,
    eventId: number,
    organizationId: number | null,
    targets: KarmaTarget[],
    dryRun: boolean,
  ): Promise<ReconcileSummary> {
    const where =
      'userId' in owner
        ? { user_id: owner.userId }
        : { organization_id: owner.organizationId };
    const account = await tx.karma_account.findUnique({
      where,
      select: { id: true, balance: true },
    });
    const rows = account
      ? await tx.karma_entry.findMany({
          where: { account_id: account.id, event_id: eventId },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            origin: true,
            subject_id: true,
            seq: true,
            operation: true,
            amount: true,
            applied: true,
          },
        })
      : [];
    const last = new Map<string, (typeof rows)[number]>();
    for (const r of rows)
      last.set(targetKey({ origin: r.origin, subjectId: r.subject_id }), r);
    const active: ActiveGrant[] = [...last.values()]
      .filter((r) => r.operation === 'grant')
      .map((r) => ({
        origin: r.origin,
        subjectId: r.subject_id,
        entryId: r.id,
        amount: r.amount,
        applied: r.applied,
        lastSeq: r.seq,
      }));
    const lastSeq = new Map(
      [...last.entries()].map(([key, r]) => [key, r.seq]),
    );
    const ops = planOperations(active, lastSeq, targets);
    if (ops.length === 0) return { written: 0, entries: [] };

    // Règle des bornes : solde = repli des attributions en vigueur (cf. `foldBalance`)
    const inForce = account
      ? await tx.karma_entry.findMany({
          where: {
            account_id: account.id,
            operation: 'grant',
            reversed_by: { is: null },
          },
          orderBy: { id: 'asc' },
          select: { id: true, amount: true },
        })
      : [];
    let balance = foldBalance(inForce.map((g) => g.amount));
    const computed = ops.map((op, k) => {
      if (op.operation === 'grant')
        inForce.push({ id: -1 - k, amount: op.target.amount });
      else
        inForce.splice(
          inForce.findIndex((g) => g.id === op.grant.entryId),
          1,
        );
      const next = foldBalance(inForce.map((g) => g.amount));
      const m = { applied: next - balance, balanceAfter: next };
      balance = next;
      return { op, ...m };
    });
    const summary: ReconcileSummary = {
      written: dryRun ? 0 : computed.length,
      entries: computed.map(({ op, applied }) => ({
        origin: op.operation === 'grant' ? op.target.origin : op.grant.origin,
        operation: op.operation,
        amount: op.operation === 'grant' ? op.target.amount : -op.grant.amount,
        applied,
      })),
    };
    if (dryRun) return summary;

    const accountId =
      account?.id ??
      (
        await tx.karma_account.create({
          data: { ...where, balance: KARMA_SCALE.initial },
          select: { id: true },
        })
      ).id;
    for (const { op, applied, balanceAfter } of computed)
      await tx.karma_entry.create({
        data: this.entryData(op, {
          accountId,
          eventId,
          organizationId,
          applied,
          balanceAfter,
        }),
      });
    await tx.karma_account.update({
      where: { id: accountId },
      data: { balance },
    });
    return summary;
  }

  private entryData(
    op: KarmaOperation,
    c: {
      accountId: number;
      eventId: number;
      organizationId: number | null;
      applied: number;
      balanceAfter: number;
    },
  ): Prisma.karma_entryUncheckedCreateInput {
    const base = {
      account_id: c.accountId,
      seq: op.seq,
      applied: c.applied,
      balance_after: c.balanceAfter,
      scale_version: KARMA_SCALE.version,
      event_id: c.eventId,
      organization_id: c.organizationId,
    };
    if (op.operation === 'revoke')
      return {
        ...base,
        origin: op.grant.origin,
        subject_id: op.grant.subjectId,
        operation: 'revoke',
        amount: -op.grant.amount,
        reverses_id: op.grant.entryId,
      };
    return {
      ...base,
      origin: op.target.origin,
      subject_id: op.target.subjectId,
      operation: 'grant',
      amount: op.target.amount,
      assignment_id: op.target.assignmentId,
      source_id: op.target.sourceId,
      source_kind: op.target.sourceKind,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Consultation
  // ---------------------------------------------------------------------------------------------

  private scale() {
    return {
      initial: KARMA_SCALE.initial,
      min: KARMA_SCALE.min,
      max: KARMA_SCALE.max,
      version: KARMA_SCALE.version,
    };
  }

  /** Karma personnel : jamais public, lisible par son seul titulaire. */
  async mine(user: AuthUser) {
    const account = await this.prisma.karma_account.findUnique({
      where: { user_id: user.userId },
      select: { balance: true, updated_at: true },
    });
    return {
      balance: account?.balance ?? KARMA_SCALE.initial,
      updatedAt: account?.updated_at ?? null,
      scale: this.scale(),
    };
  }

  myHistory(user: AuthUser, query: { cursor?: number; limit?: number }) {
    return this.history({ user_id: user.userId }, query);
  }

  /**
   * Karma d'une association : visible comme sa fiche publique (active, ou membre / admin).
   * Indépendant de ses membres : un transfert de propriété ne le modifie pas.
   */
  async organizationKarma(organizationId: number, user: AuthUser) {
    await this.assertCanViewOrganization(organizationId, user);
    const account = await this.prisma.karma_account.findUnique({
      where: { organization_id: organizationId },
      select: { balance: true, updated_at: true },
    });
    return {
      organizationId,
      balance: account?.balance ?? KARMA_SCALE.initial,
      updatedAt: account?.updated_at ?? null,
      scale: this.scale(),
    };
  }

  /** Historique associatif : propriétaire, gestionnaires et admins uniquement. */
  async organizationHistory(
    organizationId: number,
    user: AuthUser,
    query: { cursor?: number; limit?: number },
  ) {
    await this.resourceAccess.assertCanManageOrganization(organizationId, user);
    return this.history({ organization_id: organizationId }, query);
  }

  /**
   * Historique paginé (curseur décroissant). Aucun motif, justificatif, auteur de décision ni
   * tiers : origine, valeurs, solde et événement concerné seulement.
   */
  private async history(
    account: Prisma.karma_accountWhereInput,
    query: { cursor?: number; limit?: number },
  ) {
    const take = Math.min(Math.max(query.limit ?? 20, 1), KARMA_PAGE_MAX);
    const rows = await this.prisma.karma_entry.findMany({
      where: {
        account,
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: take + 1,
      select: ENTRY_SELECT,
    });
    const items = rows.slice(0, take).map((r) => ({
      id: r.id,
      origin: r.origin,
      operation: r.operation,
      /** Absence ou désistement tardif (sanction) ; null sinon */
      reason:
        r.origin === karma_origin.missed_commitment ? r.source_kind : null,
      amount: r.amount,
      applied: r.applied,
      balanceAfter: r.balance_after,
      scaleVersion: r.scale_version,
      createdAt: r.created_at,
      event: r.event,
    }));
    return {
      items,
      nextCursor: rows.length > take ? items[items.length - 1].id : null,
    };
  }

  private async assertCanViewOrganization(id: number, user: AuthUser) {
    const organization = await this.prisma.organization.findUnique({
      where: { id },
      select: ResourceAccessService.organizationAccessSelect(user),
    });
    if (
      !organization ||
      (organization.status !== organization_status.active &&
        !this.resourceAccess.canManage(organization, user))
    )
      throw new NotFoundException('Association introuvable');
  }

  // ---------------------------------------------------------------------------------------------
  // Préparation des badges (lot 6b) — lecture seule, non exposée
  // ---------------------------------------------------------------------------------------------

  /**
   * Réalisations effectives d'un bénévole, déduites des récompenses en vigueur du registre
   * (participations validées non compensées) : événements, associations, domaines, catégories
   * des compétences des tâches réellement effectuées, remplacements tardifs réalisés.
   */
  async achievementFacts(userId: number) {
    const rows = await this.prisma.karma_entry.findMany({
      where: {
        account: { user_id: userId },
        operation: 'grant',
        reversed_by: null,
        origin: {
          in: [karma_origin.participation, karma_origin.late_replacement],
        },
      },
      select: { origin: true, event_id: true, organization_id: true },
    });
    const events = [
      ...new Set(
        rows
          .filter((r) => r.origin === karma_origin.participation)
          .map((r) => r.event_id)
          .filter((id): id is number => id !== null),
      ),
    ];
    const [domains, categories] = await Promise.all([
      this.prisma.event_domain.findMany({
        where: { event_id: { in: events } },
        select: { domain_name: true },
        distinct: ['domain_name'],
      }),
      this.prisma.skill_has_category.findMany({
        where: {
          skill: {
            task_skill: {
              some: {
                task: {
                  event_id: { in: events },
                  slots: {
                    some: {
                      karma_events: {
                        some: {
                          user_id: userId,
                          kind: karma_event_kind.participation,
                          status: karma_event_status.confirmed,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        select: { skill_Category_name: true },
        distinct: ['skill_Category_name'],
      }),
    ]);
    return {
      events,
      organizations: [
        ...new Set(
          rows
            .filter((r) => r.origin === karma_origin.participation)
            .map((r) => r.organization_id)
            .filter((id): id is number => id !== null),
        ),
      ],
      domains: domains.map((d) => d.domain_name),
      skillCategories: categories.map((c) => c.skill_Category_name),
      lateReplacements: rows.filter(
        (r) => r.origin === karma_origin.late_replacement,
      ).length,
    };
  }
}
