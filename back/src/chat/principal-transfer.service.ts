import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import { principal_transfer_status } from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { notify } from 'src/notification/notify';
import { conflict } from 'src/schedule/schedule.service';
import { ChatService } from './chat.service';

type Tx = Prisma.TransactionClient;
const READ_COMMITTED = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
};

const notFound = () =>
  new NotFoundException({
    statusCode: 404,
    message: 'Demande de transfert introuvable',
    code: 'TRANSFER_NOT_FOUND',
  });

/**
 * Transfert de la responsabilité d'organisateur principal (lot 7a). Proposé par le principal
 * effectif à un membre de l'association ou à un co-organisateur actif de l'événement, accepté
 * explicitement par le destinataire. Toute écriture sous verrou de la ligne `event` : un seul
 * principal à tout moment, une seule demande en attente par événement (`open_event_id`).
 * Aucun droit sur l'association n'est accordé : un co-organisateur devenu principal reste
 * délégué de CET événement (`principal_delegated`).
 */
@Injectable()
export class PrincipalTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly chat: ChatService,
  ) {}

  private lockEvent(tx: Tx, eventId: number) {
    return tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
  }

  /** Destinataire éligible : membre de l'association ou co-organisateur actif, compte actif. */
  private async eligibility(tx: Tx, eventId: number, userId: number) {
    const account = await tx.user.findUnique({
      where: { id: userId },
      select: { deleted_at: true },
    });
    if (!account || account.deleted_at) return null;
    const role = await this.resourceAccess.eventRole(eventId, userId, tx);
    if (!role || (!role.isMember && !role.isCoOrganizer)) return null;
    return role;
  }

  async propose(eventId: number, targetId: number, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockEvent(tx, eventId);
      const role = await this.resourceAccess.eventRole(
        eventId,
        user.userId,
        tx,
      );
      if (!role) throw new NotFoundException('Événement introuvable');
      if (!role.capabilities.has('principal_transfer'))
        throw new ForbiddenException({
          statusCode: 403,
          message: "Action réservée à l'organisateur principal de l'événement.",
          code: 'PRINCIPAL_ONLY',
        });
      if (targetId === user.userId)
        throw new BadRequestException({
          statusCode: 400,
          message: 'Vous êtes déjà organisateur principal.',
          code: 'TRANSFER_TO_SELF',
        });
      if (!(await this.eligibility(tx, eventId, targetId)))
        throw new BadRequestException({
          statusCode: 400,
          message:
            "Seul un membre de l'association ou un co-organisateur de l'événement peut devenir organisateur principal.",
          code: 'TRANSFER_NOT_ELIGIBLE',
        });
      try {
        const created = await tx.event_principal_transfer.create({
          data: {
            event_id: eventId,
            from_user_id: user.userId,
            to_user_id: targetId,
            open_event_id: eventId,
          },
          select: { id: true },
        });
        // Lot 7f : demande à accepter explicitement (notification d'action + e-mail)
        const name = await this.eventName(tx, eventId);
        await notify(
          tx,
          [
            {
              userId: targetId,
              kind: 'principal_transfer_requested',
              title: 'Responsabilité principale proposée',
              body: `On vous propose de devenir organisateur principal de « ${name} ». Acceptez ou refusez la demande.`,
              link: '/mes-evenements#transferts',
              resourceType: 'event_principal_transfer',
              resourceId: created.id,
              eventId,
              dedupeKey: `principal-transfer:${created.id}`,
              email: true,
            },
          ],
          user.userId,
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          throw conflict(
            'Une demande de transfert est déjà en attente pour cet événement.',
            'TRANSFER_PENDING',
          );
        throw error;
      }
    }, READ_COMMITTED);
    return this.history(eventId, user);
  }

  /**
   * Acceptation par le destinataire. Demande devenue sans objet (expéditeur plus principal,
   * destinataire plus éligible) : marquée `superseded`, 409 TRANSFER_STALE.
   */
  async accept(transferId: number, user: AuthUser) {
    const eventId = await this.eventOf(transferId, user, 'to');
    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lockEvent(tx, eventId);
      const t = await this.pending(tx, transferId);
      const from = t.from_user_id
        ? await this.resourceAccess.eventRole(eventId, t.from_user_id, tx)
        : null;
      const target = await this.eligibility(tx, eventId, user.userId);
      const now = new Date();
      if (!from || from.principalId !== t.from_user_id || !target) {
        await this.close(tx, transferId, 'superseded', now);
        return 'stale' as const;
      }
      await tx.event.update({
        where: { id: eventId },
        data: {
          principal_organizer_id: user.userId,
          principal_delegated: !target.isMember,
        },
      });
      // Le nouveau principal n'est plus co-organisateur (ligne conservée dans l'historique)
      await tx.event_co_organizer.updateMany({
        where: { event_id: eventId, active_user_id: user.userId },
        data: {
          active_user_id: null,
          removed_at: now,
          removed_by_id: null,
          removal_reason: 'Devenu organisateur principal',
        },
      });
      await this.close(tx, transferId, 'accepted', now);
      await this.answered(tx, t, eventId, 'accepted', user.userId);
      return 'accepted' as const;
    }, READ_COMMITTED);
    if (outcome === 'stale')
      throw conflict(
        "Cette demande n'est plus valable : l'organisateur principal ou vos droits ont changé.",
        'TRANSFER_STALE',
      );
    return this.history(eventId, user);
  }

  async decline(transferId: number, user: AuthUser) {
    return this.respond(transferId, user, 'to', 'declined');
  }

  /** Annulation par l'expéditeur tant que la demande est en attente. */
  async cancel(transferId: number, user: AuthUser) {
    return this.respond(transferId, user, 'from', 'cancelled');
  }

  private async respond(
    transferId: number,
    user: AuthUser,
    side: 'from' | 'to',
    status: principal_transfer_status,
  ) {
    const eventId = await this.eventOf(transferId, user, side);
    await this.prisma.$transaction(async (tx) => {
      await this.lockEvent(tx, eventId);
      const t = await this.pending(tx, transferId);
      await this.close(tx, transferId, status, new Date());
      if (status === 'declined')
        await this.answered(tx, t, eventId, 'declined', user.userId);
    }, READ_COMMITTED);
    return { id: transferId, status };
  }

  private async eventName(tx: Tx, eventId: number) {
    const e = await tx.event.findUnique({
      where: { id: eventId },
      select: { name: true },
    });
    return (e?.name ?? 'Événement').slice(0, 80);
  }

  /** Réponse au transfert : notification à l'expéditeur (sans identité d'un tiers). */
  private async answered(
    tx: Tx,
    t: { id: number; from_user_id: number | null },
    eventId: number,
    outcome: 'accepted' | 'declined',
    actorId: number,
  ) {
    if (!t.from_user_id) return;
    const name = await this.eventName(tx, eventId);
    await notify(
      tx,
      [
        {
          userId: t.from_user_id,
          kind: 'principal_transfer_answered',
          title:
            outcome === 'accepted' ? 'Transfert accepté' : 'Transfert refusé',
          body:
            outcome === 'accepted'
              ? `La responsabilité principale de « ${name} » a été acceptée. Vous gardez vos droits de membre de l'association.`
              : `La proposition de responsabilité principale pour « ${name} » a été refusée.`,
          link: `/event/${eventId}`,
          resourceType: 'event_principal_transfer',
          resourceId: t.id,
          eventId,
          dedupeKey: `principal-transfer-answer:${t.id}`,
          email: true,
        },
      ],
      actorId,
    );
  }

  /** Demandes reçues en attente. */
  async mine(user: AuthUser) {
    const rows = await this.prisma.event_principal_transfer.findMany({
      where: {
        to_user_id: user.userId,
        status: principal_transfer_status.pending,
      },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        event_id: true,
        from_user_id: true,
        created_at: true,
        event: { select: { name: true } },
      },
    });
    const ids = rows.flatMap((r) => (r.from_user_id ? [r.from_user_id] : []));
    const byId = new Map(
      (await this.chat.identities(ids)).map((i) => [i.userId, i]),
    );
    return rows.map((r) => ({
      id: r.id,
      eventId: r.event_id,
      eventName: r.event.name,
      from: r.from_user_id ? (byId.get(r.from_user_id) ?? null) : null,
      createdAt: r.created_at,
    }));
  }

  /** Historique des transferts : équipe de l'événement (membres, principal, co-organisateurs). */
  async history(eventId: number, user: AuthUser) {
    const role = await this.resourceAccess.eventRole(eventId, user.userId);
    if (!role) throw new NotFoundException('Événement introuvable');
    if (!role.capabilities.has('chat_lead'))
      throw new ForbiddenException({
        statusCode: 403,
        message: "Réservé à l'équipe organisatrice de l'événement.",
        code: 'EVENT_TEAM_ONLY',
      });
    const rows = await this.prisma.event_principal_transfer.findMany({
      where: { event_id: eventId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    const ids = new Set<number>();
    if (role.principalId !== null) ids.add(role.principalId);
    for (const r of rows) {
      if (r.from_user_id) ids.add(r.from_user_id);
      if (r.to_user_id) ids.add(r.to_user_id);
    }
    const byId = new Map(
      (await this.chat.identities([...ids])).map((i) => [i.userId, i]),
    );
    const who = (id: number | null) =>
      id === null ? null : (byId.get(id) ?? null);
    return {
      principal: who(role.principalId),
      canTransfer: role.capabilities.has('principal_transfer'),
      transfers: rows.map((r) => ({
        id: r.id,
        from: who(r.from_user_id),
        to: who(r.to_user_id),
        status: r.status,
        createdAt: r.created_at,
        respondedAt: r.responded_at,
      })),
    };
  }

  private async eventOf(
    transferId: number,
    user: AuthUser,
    side: 'from' | 'to',
  ) {
    const t = await this.prisma.event_principal_transfer.findUnique({
      where: { id: transferId },
      select: { event_id: true, from_user_id: true, to_user_id: true },
    });
    const owner = side === 'from' ? t?.from_user_id : t?.to_user_id;
    if (!t || owner !== user.userId) throw notFound();
    return t.event_id;
  }

  private async pending(tx: Tx, transferId: number) {
    const t = await tx.event_principal_transfer.findUniqueOrThrow({
      where: { id: transferId },
    });
    if (t.status !== principal_transfer_status.pending)
      throw conflict(
        "Cette demande de transfert n'est plus en attente.",
        'TRANSFER_NOT_PENDING',
      );
    return t;
  }

  private close(
    tx: Tx,
    transferId: number,
    status: principal_transfer_status,
    now: Date,
  ) {
    return tx.event_principal_transfer.update({
      where: { id: transferId },
      data: { status, open_event_id: null, responded_at: now },
    });
  }
}
