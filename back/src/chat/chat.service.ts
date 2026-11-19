import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import { assignment_status } from 'prisma/generated/prisma/enums';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { conflict } from 'src/schedule/schedule.service';
import { ChatAccessService, ChatRoomContext } from './chat-access.service';
import { ChatRole, TEAM_ROLES, assignmentGrantsAccess } from './chat-rules';

const ROLE_ORDER: Record<ChatRole, number> = {
  principal: 0,
  co_organizer: 1,
  manager: 2,
  volunteer: 3,
};

/** Identité minimale d'un participant (règle 4) : ni nom complet, ni coordonnées. */
export interface PublicIdentity {
  userId: number;
  firstName: string | null;
  lastInitial: string | null;
  photo: string | null;
}

const forbidden = (message: string, code: string) =>
  new ForbiddenException({ statusCode: 403, message, code });

/**
 * Socle du chat événementiel (lot 7a) : salons accessibles, état et permissions, participants
 * autorisés, co-organisateurs. Aucun message ni WebSocket à ce stade.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly resourceAccess: ResourceAccessService,
  ) {}

  // ── Salons ──

  /** Salons accessibles (expirés exclus), dernière activité métier d'abord. */
  async listRooms(user: AuthUser) {
    const ids = await this.access.candidateEventIds(user.userId);
    const contexts = await this.access.contextsFor(user.userId, ids);
    return [...contexts.values()]
      .filter((c) => c.access.role && c.access.permissions.read)
      .map((c) => this.view(c))
      .sort(
        (a, b) =>
          (b.event.start?.getTime() ?? 0) - (a.event.start?.getTime() ?? 0),
      );
  }

  async room(roomId: number, user: AuthUser) {
    return this.view(await this.access.forRoom(roomId, user.userId));
  }

  async roomOfEvent(eventId: number, user: AuthUser) {
    return this.view(await this.access.forEvent(eventId, user.userId));
  }

  private view(c: ChatRoomContext) {
    return {
      id: c.roomId,
      eventId: c.eventId,
      event: c.event,
      organization: c.organization,
      state: c.timeline.state,
      effectiveEndAt: c.timeline.effectiveEndAt,
      readOnlyAt: c.timeline.readOnlyAt,
      expiresAt: c.timeline.expiresAt,
      organizationActive: c.organizationActive,
      role: c.access.role,
      permissions: c.access.permissions,
    };
  }

  /** Participants autorisés (droits recalculés) : identité minimale, rôle courant, missions. */
  async participants(roomId: number, user: AuthUser) {
    const c = await this.access.forRoom(roomId, user.userId);
    if (!c.access.permissions.viewParticipants)
      throw forbidden('Ce salon a expiré.', 'CHAT_EXPIRED');

    const [event, managers, coOrganizers] = await Promise.all([
      this.prisma.event.findUniqueOrThrow({
        where: { id: c.eventId },
        select: { cancelled_at: true },
      }),
      c.organization
        ? this.prisma.organization_manager.findMany({
            where: { organization_id: c.organization.id },
            select: { user_id: true },
          })
        : ([] as { user_id: number }[]),
      this.prisma.event_co_organizer.findMany({
        where: { event_id: c.eventId, active_user_id: { not: null } },
        select: { user_id: true },
      }),
    ]);
    const volunteersVisible =
      c.timeline.state !== 'team_only' && c.organizationActive;
    const assignments = await this.prisma.task_assign.findMany({
      where: { task: { event_id: c.eventId } },
      select: {
        user_id: true,
        status: true,
        cancelled_at: true,
        task: { select: { id: true, name: true } },
      },
    });

    const roles = new Map<number, ChatRole>();
    const grant = (id: number | null, role: ChatRole) => {
      if (id === null) return;
      const current = roles.get(id);
      if (!current || ROLE_ORDER[role] < ROLE_ORDER[current])
        roles.set(id, role);
    };
    grant(c.principalId, 'principal');
    coOrganizers.forEach((co) => grant(co.user_id, 'co_organizer'));
    grant(c.ownerId, 'manager');
    managers.forEach((m) => grant(m.user_id, 'manager'));
    const missions = new Map<number, Map<number, string>>();
    for (const a of assignments) {
      if (!assignmentGrantsAccess(a, event.cancelled_at)) continue;
      if (volunteersVisible) grant(a.user_id, 'volunteer');
      const own = missions.get(a.user_id) ?? new Map<number, string>();
      own.set(a.task.id, a.task.name);
      missions.set(a.user_id, own);
    }

    const identities = await this.identities([...roles.keys()]);
    return identities
      .map((identity) => ({
        ...identity,
        role: roles.get(identity.userId)!,
        missions: [
          ...(missions.get(identity.userId) ?? new Map<number, string>()),
        ].map(([taskId, name]) => ({ taskId, name })),
      }))
      .sort(
        (a, b) =>
          ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
          (a.firstName ?? '').localeCompare(b.firstName ?? '', 'fr'),
      );
  }

  /** Identités minimales, comptes supprimés exclus. */
  async identities(userIds: number[]): Promise<PublicIdentity[]> {
    if (userIds.length === 0) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, deleted_at: null },
      select: {
        id: true,
        profil: {
          select: { first_name: true, last_name: true, profil_picture: true },
          take: 1,
        },
      },
    });
    return users.map((u) => {
      const p = u.profil[0];
      return {
        userId: u.id,
        firstName: p?.first_name ?? null,
        lastInitial: p?.last_name ? `${p.last_name.trim().charAt(0)}.` : null,
        photo: p?.profil_picture ?? null,
      };
    });
  }

  // ── Co-organisateurs ──

  /** Principal, co-organisateurs actifs et historique : équipe du salon seulement. */
  async coOrganizers(eventId: number, user: AuthUser) {
    const c = await this.access.forEvent(eventId, user.userId);
    if (!c.access.role || !TEAM_ROLES.includes(c.access.role))
      throw forbidden(
        "Réservé à l'équipe organisatrice de l'événement.",
        'EVENT_TEAM_ONLY',
      );
    const rows = await this.prisma.event_co_organizer.findMany({
      where: { event_id: eventId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    const ids = new Set<number>();
    if (c.principalId !== null) ids.add(c.principalId);
    for (const r of rows) {
      ids.add(r.user_id);
      if (r.designated_by_id !== null) ids.add(r.designated_by_id);
      if (r.removed_by_id !== null) ids.add(r.removed_by_id);
    }
    const byId = new Map(
      (await this.identities([...ids])).map((i) => [i.userId, i]),
    );
    const who = (id: number | null) =>
      id === null ? null : (byId.get(id) ?? null);
    return {
      principal: who(c.principalId),
      canManage: c.access.permissions.manageCoOrganizers,
      coOrganizers: rows
        .filter((r) => r.active_user_id !== null)
        .map((r) => ({
          ...who(r.user_id),
          userId: r.user_id,
          since: r.created_at,
        })),
      history: rows.map((r) => ({
        id: r.id,
        user: who(r.user_id),
        designatedBy: who(r.designated_by_id),
        designatedAt: r.created_at,
        removedAt: r.removed_at,
        removedBy: who(r.removed_by_id),
        removalReason: r.removal_reason,
        automatic: r.removed_at !== null && r.removed_by_id === null,
      })),
    };
  }

  /**
   * Désignation par le principal seul, sous verrou de l'événement. Éligible : membre de
   * l'association ou bénévole ayant une affectation non annulée sur CET événement. Aucun droit
   * sur l'association ni sur les autres événements n'en découle.
   */
  async designate(eventId: number, targetId: number, user: AuthUser) {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
        const c = await this.principalOf(eventId, user, tx);
        if (targetId === c.principalId)
          throw new BadRequestException({
            statusCode: 400,
            message:
              "L'organisateur principal ne peut pas être co-organisateur.",
            code: 'CO_ORGANIZER_IS_PRINCIPAL',
          });
        const target = await tx.user.findUnique({
          where: { id: targetId },
          select: { deleted_at: true },
        });
        if (!target || target.deleted_at)
          throw new NotFoundException({
            statusCode: 404,
            message: 'Compte introuvable',
            code: 'USER_NOT_FOUND',
          });
        const member =
          !!c.organization &&
          (c.ownerId === targetId ||
            (await tx.organization_manager.count({
              where: { organization_id: c.organization.id, user_id: targetId },
            })) > 0);
        const assignment = member
          ? 0
          : await tx.task_assign.count({
              where: {
                user_id: targetId,
                task: { event_id: eventId },
                status: { not: assignment_status.cancelled },
              },
            });
        if (!member && assignment === 0)
          throw new BadRequestException({
            statusCode: 400,
            message:
              "Seul un membre de l'association ou un bénévole affecté à cet événement peut être désigné.",
            code: 'CO_ORGANIZER_NOT_ELIGIBLE',
          });
        try {
          await tx.event_co_organizer.create({
            data: {
              event_id: eventId,
              user_id: targetId,
              active_user_id: targetId,
              designated_by_id: user.userId,
            },
          });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          )
            throw conflict(
              'Ce compte est déjà co-organisateur de cet événement.',
              'ALREADY_CO_ORGANIZER',
            );
          throw error;
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.coOrganizers(eventId, user);
  }

  /** Retrait par le principal seul : la ligne est conservée (historique), droits recalculés. */
  async remove(
    eventId: number,
    targetId: number,
    reason: string | undefined,
    user: AuthUser,
  ) {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM event WHERE id = ${eventId} FOR UPDATE`;
        await this.principalOf(eventId, user, tx);
        const { count } = await tx.event_co_organizer.updateMany({
          where: { event_id: eventId, active_user_id: targetId },
          data: {
            active_user_id: null,
            removed_at: new Date(),
            removed_by_id: user.userId,
            removal_reason: reason ?? null,
          },
        });
        if (count === 0)
          throw new NotFoundException({
            statusCode: 404,
            message: "Ce compte n'est pas co-organisateur de cet événement.",
            code: 'CO_ORGANIZER_NOT_FOUND',
          });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.coOrganizers(eventId, user);
  }

  /**
   * Principal effectif seul (capacité `co_organizers`, `event-roles.ts`), indépendamment de
   * l'état du salon : la délégation sert aussi à la gestion métier après la fin du chat.
   */
  private async principalOf(
    eventId: number,
    user: AuthUser,
    tx: Prisma.TransactionClient,
  ) {
    const role = await this.resourceAccess.eventRole(eventId, user.userId, tx);
    if (!role)
      throw new NotFoundException({
        statusCode: 404,
        message: 'Événement introuvable',
        code: 'EVENT_NOT_FOUND',
      });
    if (!role.capabilities.has('co_organizers'))
      throw forbidden(
        "Action réservée à l'organisateur principal de l'événement.",
        'PRINCIPAL_ONLY',
      );
    return {
      principalId: role.principalId,
      ownerId: role.ownerId,
      organization:
        role.event.organization_id !== null
          ? { id: role.event.organization_id }
          : null,
    };
  }
}
