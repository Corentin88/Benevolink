import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { Prisma } from 'prisma/generated/prisma/client';
import {
  assignment_status,
  event_status,
  organization_status,
  task_slot_status,
} from 'prisma/generated/prisma/enums';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import { effectivePrincipalId } from 'src/auth/access/event-roles';
import { lastSlotEnds } from 'src/event/effective-end';
import {
  CHAT_EXPIRY_MS,
  ChatAccess,
  ChatRole,
  ChatTimeline,
  assignmentGrantsAccess,
  chatTimeline,
  resolveChatAccess,
} from './chat-rules';

type Db = Prisma.TransactionClient | PrismaService;

/** Contexte d'un salon pour un compte : seule source des droits (REST et futur WebSocket). */
export interface ChatRoomContext {
  roomId: number;
  eventId: number;
  event: {
    name: string | null;
    status: event_status;
    start: Date | null;
    end: Date | null;
  };
  organization: { id: number; name: string } | null;
  organizationActive: boolean;
  ownerId: number | null;
  principalId: number | null;
  timeline: ChatTimeline;
  access: ChatAccess;
}

const eventSelect = {
  id: true,
  name: true,
  status: true,
  start: true,
  end: true,
  closed_at: true,
  cancelled_at: true,
  principal_organizer_id: true,
  principal_delegated: true,
  chat_room: { select: { id: true } },
  organization: {
    select: { id: true, name: true, status: true, user_id: true },
  },
} as const;

/**
 * Politique d'accès centralisée aux salons (lot 7a). Tout recalculé à chaque appel à partir des
 * droits réels : appartenance à l'association, désignation active, affectations, cycle de vie.
 * Un retrait (désistement, annulation, retrait de co-organisateur ou de gestionnaire) prend donc
 * effet à la requête suivante, sans état à invalider. Un admin n'a aucun accès libre.
 */
@Injectable()
export class ChatAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Contextes des événements donnés (salons existants seulement), en requêtes groupées. */
  async contextsFor(
    userId: number,
    eventIds: number[],
    db: Db = this.prisma,
    now = new Date(),
  ): Promise<Map<number, ChatRoomContext>> {
    const result = new Map<number, ChatRoomContext>();
    if (eventIds.length === 0) return result;
    const [account, events] = await Promise.all([
      db.user.findUnique({
        where: { id: userId },
        select: { deleted_at: true, suspended_at: true },
      }),
      db.event.findMany({
        where: { id: { in: eventIds } },
        select: eventSelect,
      }),
    ]);
    if (!account) return result;
    const ids = events.map((e) => e.id);
    if (ids.length === 0) return result;
    const orgIds = [
      ...new Set(
        events.flatMap((e) => (e.organization ? [e.organization.id] : [])),
      ),
    ];
    const principalIds = events.flatMap((e) =>
      e.principal_organizer_id !== null ? [e.principal_organizer_id] : [],
    );
    const [managers, coOrganizers, assignments, slotEnds, exclusions] =
      await Promise.all([
        orgIds.length
          ? db.organization_manager.findMany({
              where: {
                organization_id: { in: orgIds },
                user_id: { in: [userId, ...principalIds] },
              },
              select: { organization_id: true, user_id: true },
            })
          : ([] as { organization_id: number; user_id: number }[]),
        db.event_co_organizer.findMany({
          where: { event_id: { in: ids }, active_user_id: userId },
          select: { event_id: true },
        }),
        db.task_assign.findMany({
          where: { user_id: userId, task: { event_id: { in: ids } } },
          select: {
            status: true,
            cancelled_at: true,
            task: { select: { event_id: true } },
          },
        }),
        lastSlotEnds(db, ids),
        // Lot 7h : exclusions en vigueur (prioritaires sur l'affectation, jamais sur l'équipe)
        db.event_exclusion.findMany({
          where: { event_id: { in: ids }, active_user_id: userId },
          select: { event_id: true },
        }),
      ]);

    for (const event of events) {
      if (!event.chat_room) continue;
      const org = event.organization;
      const orgManagers = managers
        .filter((m) => m.organization_id === org?.id)
        .map((m) => m.user_id);
      const ownerId = org?.user_id ?? null;
      const principalId = effectivePrincipalId(
        event.principal_organizer_id,
        event.principal_delegated,
        ownerId,
        orgManagers,
      );
      const timeline = chatTimeline(
        {
          status: event.status,
          end: event.end,
          closedAt: event.closed_at,
          cancelledAt: event.cancelled_at,
          lastSlotEnd: slotEnds.get(event.id) ?? null,
        },
        now,
      );
      const organizationActive =
        !!org && org.status === organization_status.active;
      const access = resolveChatAccess({
        userId,
        // Lot 7i : compte suspendu = aucun accès (comme un compte supprimé)
        deleted: !!account.deleted_at || !!account.suspended_at,
        excluded: exclusions.some((x) => x.event_id === event.id),
        timeline,
        organizationActive,
        principalId,
        isOrganizationMember:
          !!org && (ownerId === userId || orgManagers.includes(userId)),
        isCoOrganizer: coOrganizers.some((c) => c.event_id === event.id),
        hasVolunteerAccess: assignments.some(
          (a) =>
            a.task.event_id === event.id &&
            assignmentGrantsAccess(a, event.cancelled_at),
        ),
      });
      result.set(event.id, {
        roomId: event.chat_room.id,
        eventId: event.id,
        event: {
          name: event.name,
          status: event.status,
          start: event.start,
          end: event.end,
        },
        organization: org ? { id: org.id, name: org.name } : null,
        organizationActive,
        ownerId,
        principalId,
        timeline,
        access,
      });
    }
    return result;
  }

  /** Contexte d'un événement ; 404 si le compte n'a aucun rôle sur ce salon (aucune fuite). */
  async forEvent(
    eventId: number,
    userId: number,
    db: Db = this.prisma,
    now = new Date(),
  ): Promise<ChatRoomContext> {
    const context = (await this.contextsFor(userId, [eventId], db, now)).get(
      eventId,
    );
    if (!context?.access.role)
      throw new NotFoundException({
        statusCode: 404,
        message: 'Salon introuvable',
        code: 'CHAT_ROOM_NOT_FOUND',
      });
    return context;
  }

  async forRoom(roomId: number, userId: number, now = new Date()) {
    const room = await this.prisma.chat_room.findUnique({
      where: { id: roomId },
      select: { event_id: true },
    });
    if (!room)
      throw new NotFoundException({
        statusCode: 404,
        message: 'Salon introuvable',
        code: 'CHAT_ROOM_NOT_FOUND',
      });
    return this.forEvent(room.event_id, userId, this.prisma, now);
  }

  /**
   * Événements susceptibles d'avoir un salon non expiré pour ce compte : équipe de l'association,
   * co-organisateur actif ou affectation (toute), hors événements terminés ou annulés depuis plus
   * de 7 jours (fin prévue, clôture et dernier créneau non annulé compris).
   */
  async candidateEventIds(userId: number, now = new Date()) {
    const cutoff = new Date(now.getTime() - CHAT_EXPIRY_MS);
    const events = await this.prisma.event.findMany({
      where: {
        chat_room: { isNot: null },
        AND: [
          {
            OR: [
              {
                organization:
                  ResourceAccessService.managedOrganizationsWhere(userId),
              },
              { co_organizers: { some: { active_user_id: userId } } },
              {
                task: { some: { task_assign: { some: { user_id: userId } } } },
              },
            ],
          },
          {
            OR: [
              {
                status: {
                  in: [
                    event_status.draft,
                    event_status.published,
                    event_status.in_progress,
                  ],
                },
              },
              { status: event_status.cancelled, cancelled_at: { gt: cutoff } },
              {
                status: event_status.end,
                OR: [
                  { end: { gt: cutoff } },
                  { closed_at: { gt: cutoff } },
                  {
                    task: {
                      some: {
                        slots: {
                          some: {
                            status: { not: task_slot_status.cancelled },
                            end: { gt: cutoff },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      select: { id: true },
      orderBy: { id: 'desc' },
    });
    return events.map((e) => e.id);
  }

  /**
   * Participants autorisés d'un salon À CET INSTANT (lecteurs), avec leur rôle courant : seule
   * source pour la diffusion temps réel, les notifications et la liste des participants.
   * Salon expiré = personne ; brouillon ou association non active = équipe seule. Comptes
   * supprimés exclus. Mêmes règles que `resolveChatAccess` (recalcul complet, aucun cache).
   */
  async roomMembers(
    eventId: number,
    db: Db = this.prisma,
    now = new Date(),
  ): Promise<RoomMembers | null> {
    const event = await db.event.findUnique({
      where: { id: eventId },
      select: eventSelect,
    });
    if (!event?.chat_room) return null;
    const org = event.organization;
    const [managers, coOrganizers, assignments, slotEnds, excluded] =
      await Promise.all([
        org
          ? db.organization_manager.findMany({
              where: { organization_id: org.id },
              select: { user_id: true },
            })
          : ([] as { user_id: number }[]),
        db.event_co_organizer.findMany({
          where: { event_id: eventId, active_user_id: { not: null } },
          select: { user_id: true },
        }),
        db.task_assign.findMany({
          where: { task: { event_id: eventId } },
          select: {
            user_id: true,
            status: true,
            cancelled_at: true,
            task: { select: { id: true, name: true } },
          },
        }),
        lastSlotEnds(db, [eventId]),
        db.event_exclusion.findMany({
          where: { event_id: eventId, active_user_id: { not: null } },
          select: { user_id: true },
        }),
      ]);
    const excludedIds = new Set(excluded.map((x) => x.user_id));
    const ownerId = org?.user_id ?? null;
    const managerIds = managers.map((m) => m.user_id);
    const principalId = effectivePrincipalId(
      event.principal_organizer_id,
      event.principal_delegated,
      ownerId,
      managerIds,
    );
    const timeline = chatTimeline(
      {
        status: event.status,
        end: event.end,
        closedAt: event.closed_at,
        cancelledAt: event.cancelled_at,
        lastSlotEnd: slotEnds.get(eventId) ?? null,
      },
      now,
    );
    const organizationActive =
      !!org && org.status === organization_status.active;
    const roles = new Map<number, ChatRole>();
    const missions = new Map<number, { taskId: number; name: string }[]>();
    const activeAssignees = new Map<number, number[]>();
    if (timeline.state !== 'expired') {
      const grant = (id: number | null, role: ChatRole) => {
        if (id === null) return;
        const current = roles.get(id);
        if (!current || ROLE_ORDER[role] < ROLE_ORDER[current])
          roles.set(id, role);
      };
      grant(principalId, 'principal');
      coOrganizers.forEach((c) => grant(c.user_id, 'co_organizer'));
      if (org) {
        grant(ownerId, 'manager');
        managerIds.forEach((id) => grant(id, 'manager'));
      }
      const volunteersVisible =
        timeline.state !== 'team_only' && organizationActive;
      for (const a of assignments) {
        if (a.status === assignment_status.active) {
          const list = activeAssignees.get(a.task.id) ?? [];
          list.push(a.user_id);
          activeAssignees.set(a.task.id, list);
        } else if (!activeAssignees.has(a.task.id))
          activeAssignees.set(a.task.id, []);
        if (!assignmentGrantsAccess(a, event.cancelled_at)) continue;
        if (excludedIds.has(a.user_id)) continue;
        if (volunteersVisible) grant(a.user_id, 'volunteer');
        const own = missions.get(a.user_id) ?? [];
        if (!own.some((m) => m.taskId === a.task.id))
          own.push({ taskId: a.task.id, name: a.task.name });
        missions.set(a.user_id, own);
      }
      // Comptes supprimés ou suspendus : aucun accès
      if (roles.size) {
        const deleted = await db.user.findMany({
          where: {
            id: { in: [...roles.keys()] },
            OR: [
              { deleted_at: { not: null } },
              { suspended_at: { not: null } },
            ],
          },
          select: { id: true },
        });
        deleted.forEach((d) => roles.delete(d.id));
      }
    }
    // Tâches sans affectation : mentionnables (aucun destinataire)
    const tasks = await db.task.findMany({
      where: { event_id: eventId },
      select: { id: true, name: true },
    });
    tasks.forEach((t) => {
      if (!activeAssignees.has(t.id)) activeAssignees.set(t.id, []);
    });
    return {
      roomId: event.chat_room.id,
      eventId,
      eventName: event.name,
      timeline,
      organizationActive,
      principalId,
      roles,
      missions,
      activeAssignees,
      tasks,
    };
  }
}

export const ROLE_ORDER: Record<ChatRole, number> = {
  principal: 0,
  co_organizer: 1,
  manager: 2,
  volunteer: 3,
};

export interface RoomMembers {
  roomId: number;
  eventId: number;
  eventName: string | null;
  timeline: ChatTimeline;
  organizationActive: boolean;
  principalId: number | null;
  /** Lecteurs autorisés et rôle courant */
  roles: Map<number, ChatRole>;
  /** Missions donnant accès, par compte */
  missions: Map<number, { taskId: number; name: string }[]>;
  /** Affectés ACTIFS par tâche (mention @tâche) */
  activeAssignees: Map<number, number[]>;
  tasks: { id: number; name: string }[];
}
