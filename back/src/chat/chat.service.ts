import { outranks } from './chat-moderation-rules';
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
import { NotificationInput, notify } from 'src/notification/notify';
import { conflict } from 'src/schedule/schedule.service';
import {
  ChatAccessService,
  ChatRoomContext,
  ROLE_ORDER,
} from './chat-access.service';
import { TEAM_ROLES } from './chat-rules';
import { ChatPresenceService } from './chat-presence.service';
import { FEATURED_MAX, chatProfiles, parseFeatured } from './chat-profile';
import { unreadByRoom } from './chat-unread';
import type { ChatPreferencesDto } from './dto/chat.dto';

/** Identité minimale d'un participant (règle 4) : ni nom complet, ni coordonnées. */
export interface PublicIdentity {
  userId: number;
  firstName: string | null;
  lastInitial: string | null;
  photo: string | null;
}

export interface RoomListQuery {
  filter?: 'all' | 'unread' | 'active' | 'ended';
  q?: string;
  cursor?: number;
  limit?: number;
}

/** Recherche insensible à la casse et aux accents. */
const normalizeSearch = (v: string | undefined) =>
  (v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .slice(0, 100);

const forbidden = (message: string, code: string) =>
  new ForbiddenException({ statusCode: 403, message, code });

/**
 * Chat événementiel : salons accessibles, état et permissions, participants autorisés,
 * préférences, co-organisateurs (lots 7a-7f). Messages : `ChatMessageService`.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly presence: ChatPresenceService,
  ) {}

  // ── Salons ──

  /**
   * « Mes conversations » (lot 7c) : salons lisibles (expirés exclus), triés par dernière activité
   * (dernier message, sinon début de l'événement), filtrés et paginés CÔTÉ SERVEUR, sans limite
   * arbitraire du nombre d'événements. Curseur = position dans la liste triée.
   */
  async listRooms(user: AuthUser, query: RoomListQuery = {}) {
    const all = await this.readableRooms(user.userId);
    const unread = await unreadByRoom(
      this.prisma,
      user.userId,
      all.map((r) => r.context.roomId),
    );
    const term = normalizeSearch(query.q);
    const filtered = all.filter((r) => {
      const n = unread.get(r.context.roomId) ?? 0;
      const state = r.context.timeline.state;
      if (query.filter === 'unread' && n === 0) return false;
      if (
        query.filter === 'active' &&
        state !== 'open' &&
        state !== 'team_only'
      )
        return false;
      if (query.filter === 'ended' && state !== 'read_only') return false;
      if (
        term &&
        !normalizeSearch(
          `${r.context.event.name ?? ''} ${r.context.organization?.name ?? ''}`,
        ).includes(term)
      )
        return false;
      return true;
    });
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);
    const offset = Math.max(query.cursor ?? 0, 0);
    const page = filtered.slice(offset, offset + limit);
    return {
      items: page.map((r) => ({
        ...this.view(r.context),
        lastMessageAt: r.lastMessageAt,
        unread: unread.get(r.context.roomId) ?? 0,
        muted: r.muted,
      })),
      nextCursor: offset + limit < filtered.length ? offset + limit : null,
      total: filtered.length,
      totalUnread: [...unread.values()].reduce((a, b) => a + b, 0),
    };
  }

  /** Compteur global de l'icône de messagerie : non-lus de tous les salons lisibles. */
  async unreadTotal(user: AuthUser) {
    const all = await this.readableRooms(user.userId);
    const unread = await unreadByRoom(
      this.prisma,
      user.userId,
      all.map((r) => r.context.roomId),
    );
    const values = [...unread.values()];
    return {
      total: values.reduce((a, b) => a + b, 0),
      rooms: values.filter((n) => n > 0).length,
    };
  }

  /** Salons lisibles d'un compte, triés par dernière activité (requêtes groupées). */
  private async readableRooms(userId: number) {
    const ids = await this.access.candidateEventIds(userId);
    const contexts = await this.access.contextsFor(userId, ids);
    const readable = [...contexts.values()].filter(
      (c) => c.access.role && c.access.permissions.read,
    );
    const roomIds = readable.map((c) => c.roomId);
    const [rooms, states] = roomIds.length
      ? await Promise.all([
          this.prisma.chat_room.findMany({
            where: { id: { in: roomIds } },
            select: { id: true, last_message_at: true },
          }),
          this.prisma.chat_member_state.findMany({
            where: { room_id: { in: roomIds }, user_id: userId },
            select: { room_id: true, muted: true },
          }),
        ])
      : [[], []];
    const last = new Map(rooms.map((r) => [r.id, r.last_message_at]));
    const muted = new Set(states.filter((s) => s.muted).map((s) => s.room_id));
    return readable
      .map((context) => ({
        context,
        lastMessageAt: last.get(context.roomId) ?? null,
        muted: muted.has(context.roomId),
      }))
      .sort((a, b) => {
        const ta = (a.lastMessageAt ?? a.context.event.start)?.getTime() ?? 0;
        const tb = (b.lastMessageAt ?? b.context.event.start)?.getTime() ?? 0;
        return tb - ta || b.context.roomId - a.context.roomId;
      });
  }

  async room(roomId: number, user: AuthUser) {
    return this.detail(await this.access.forRoom(roomId, user.userId), user);
  }

  async roomOfEvent(eventId: number, user: AuthUser) {
    return this.detail(await this.access.forEvent(eventId, user.userId), user);
  }

  /** Salon sélectionné : état, droits, lecture, silencieux, épinglés. */
  private async detail(c: ChatRoomContext, user: AuthUser) {
    const [state, pins, unread] = await Promise.all([
      this.prisma.chat_member_state.findUnique({
        where: {
          room_id_user_id: { room_id: c.roomId, user_id: user.userId },
        },
        select: { last_read_message_id: true, muted: true },
      }),
      this.prisma.chat_pin.count({ where: { room_id: c.roomId } }),
      unreadByRoom(this.prisma, user.userId, [c.roomId]),
    ]);
    return {
      ...this.view(c),
      lastReadMessageId: state?.last_read_message_id ?? 0,
      muted: !!state?.muted,
      pinnedCount: pins,
      unread: unread.get(c.roomId) ?? 0,
    };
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

  /**
   * Participants autorisés (droits recalculés) : identité minimale (photo, prénom, initiale),
   * rôle COURANT, missions, karma actuel (nombre seul), événements réalisés, trois badges acquis
   * au plus, présence (sauf option de confidentialité). Jamais coordonnées, notes individuelles,
   * historique du karma ni classement. Filtre optionnel par mission.
   */
  async participants(roomId: number, user: AuthUser, taskId?: number) {
    const c = await this.access.forRoom(roomId, user.userId);
    if (!c.access.permissions.viewParticipants)
      throw forbidden('Ce salon a expiré.', 'CHAT_EXPIRED');
    const members = (await this.access.roomMembers(c.eventId))!;
    let ids = [...members.roles.keys()];
    if (taskId !== undefined)
      ids = ids.filter((id) =>
        (members.missions.get(id) ?? []).some((m) => m.taskId === taskId),
      );
    const [identities, profiles] = await Promise.all([
      this.identities(ids),
      chatProfiles(this.prisma, ids),
    ]);
    const presence = this.presence.statuses(ids);
    return {
      participants: identities
        .map((identity) => ({
          ...identity,
          role: members.roles.get(identity.userId)!,
          missions: members.missions.get(identity.userId) ?? [],
          ...profiles.get(identity.userId)!,
          presence: presence.get(identity.userId) ?? 'offline',
          // Lot 7h : droits du lecteur sur CE participant (hiérarchie, principal seul exclut)
          moderation: {
            warn:
              c.access.permissions.moderate &&
              outranks(
                c.access.role,
                user.userId,
                identity.userId,
                members.roles.get(identity.userId),
              ),
            exclude:
              c.access.permissions.exclude &&
              identity.userId !== user.userId &&
              members.roles.get(identity.userId) === 'volunteer',
          },
        }))
        .sort(
          (a, b) =>
            ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
            (a.firstName ?? '').localeCompare(b.firstName ?? '', 'fr'),
        ),
      // Missions : filtre de la liste ; mention @mission pour l'équipe habilitée
      tasks: members.tasks
        .map((t) => ({
          taskId: t.id,
          name: t.name,
          activeCount: (members.activeAssignees.get(t.id) ?? []).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    };
  }

  /** Mini-fiche d'un participant (même contenu que la liste, jamais plus). */
  async participant(roomId: number, targetId: number, user: AuthUser) {
    const list = await this.participants(roomId, user);
    const found = list.participants.find((p) => p.userId === targetId);
    if (!found)
      throw new NotFoundException({
        statusCode: 404,
        message: 'Participant introuvable',
        code: 'CHAT_PARTICIPANT_NOT_FOUND',
      });
    return found;
  }

  /** Lot 7j : compte d'un jeton d'aperçu, seulement s'il est actif (ni supprimé ni suspendu). */
  async previewAccount(userId: number) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, deleted_at: true, suspended_at: true },
    });
    if (!u || u.deleted_at || u.suspended_at) return null;
    return { userId: u.id, role: u.role };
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

  // ── Préférences du chat (7d, 7f) et badges mis en avant (7c) ──

  async preferences(user: AuthUser) {
    const row = await this.prisma.chat_preference.findUnique({
      where: { user_id: user.userId },
    });
    return {
      hidePresence: row?.hide_presence ?? false,
      mentionEmail: row?.mention_email ?? true,
      replyEmail: row?.reply_email ?? false,
      digest: row?.digest ?? 'daily',
    };
  }

  async updatePreferences(user: AuthUser, dto: ChatPreferencesDto) {
    const data = {
      ...(dto.hidePresence !== undefined
        ? { hide_presence: dto.hidePresence }
        : {}),
      ...(dto.mentionEmail !== undefined
        ? { mention_email: dto.mentionEmail }
        : {}),
      ...(dto.replyEmail !== undefined ? { reply_email: dto.replyEmail } : {}),
      ...(dto.digest !== undefined ? { digest: dto.digest } : {}),
    };
    await this.prisma.chat_preference.upsert({
      where: { user_id: user.userId },
      create: { user_id: user.userId, ...data },
      update: data,
    });
    if (dto.hidePresence !== undefined)
      this.presence.setHidden(user.userId, dto.hidePresence);
    return this.preferences(user);
  }

  async featuredBadges(user: AuthUser) {
    const [pref, earned, profile] = await Promise.all([
      this.prisma.chat_preference.findUnique({
        where: { user_id: user.userId },
        select: { featured_badges: true },
      }),
      this.prisma.badge_award.findMany({
        where: { owner_type: 'volunteer', owner_id: user.userId, active: true },
        select: { definition: { select: { code: true } } },
      }),
      chatProfiles(this.prisma, [user.userId]),
    ]);
    const chosen = parseFeatured(pref?.featured_badges);
    const owned = new Set(earned.map((e) => e.definition.code));
    return {
      mode: chosen ? 'custom' : 'auto',
      // Badges choisis encore acquis seulement (un badge retiré disparaît)
      chosen: (chosen ?? []).filter((code) => owned.has(code)),
      displayed: profile.get(user.userId)?.badges ?? [],
      max: FEATURED_MAX,
    };
  }

  /** Choix de 0 à 3 badges ACQUIS ; `null` = sélection automatique. */
  async setFeaturedBadges(user: AuthUser, codes: string[] | null) {
    let value: string[] | typeof Prisma.DbNull = Prisma.DbNull;
    if (codes !== null) {
      const unique = [...new Set(codes)];
      if (unique.length > FEATURED_MAX)
        throw new BadRequestException({
          statusCode: 400,
          message: `${FEATURED_MAX} badges au plus.`,
          code: 'CHAT_FEATURED_TOO_MANY',
        });
      const owned = unique.length
        ? await this.prisma.badge_award.count({
            where: {
              owner_type: 'volunteer',
              owner_id: user.userId,
              active: true,
              definition: { code: { in: unique } },
            },
          })
        : 0;
      if (owned !== unique.length)
        throw new BadRequestException({
          statusCode: 400,
          message: 'Seuls vos badges obtenus peuvent être affichés.',
          code: 'CHAT_FEATURED_NOT_EARNED',
        });
      value = unique;
    }
    await this.prisma.chat_preference.upsert({
      where: { user_id: user.userId },
      create: { user_id: user.userId, featured_badges: value },
      update: { featured_badges: value },
    });
    return this.featuredBadges(user);
  }

  // ── Co-organisateurs ──

  /** Principal, co-organisateurs actifs et historique : équipe du salon seulement. */
  async coOrganizers(eventId: number, user: AuthUser) {
    const role = await this.resourceAccess.eventRole(eventId, user.userId);
    const team =
      !!role &&
      (role.isMember || role.isCoOrganizer || role.principalId === user.userId);
    if (!team)
      throw forbidden(
        "Réservé à l'équipe organisatrice de l'événement.",
        'EVENT_TEAM_ONLY',
      );
    const rows = await this.prisma.event_co_organizer.findMany({
      where: { event_id: eventId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    const ids = new Set<number>();
    if (role.principalId !== null) ids.add(role.principalId);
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
    const canManage = role.capabilities.has('co_organizers');
    return {
      principal: who(role.principalId),
      canManage,
      canTransfer: role.capabilities.has('principal_transfer'),
      coOrganizers: rows
        .filter((r) => r.active_user_id !== null)
        .map((r) => ({
          ...who(r.user_id),
          userId: r.user_id,
          since: r.created_at,
        })),
      // Comptes désignables (principal seul) : membres de l'association et bénévoles affectés
      eligible: canManage
        ? await this.eligible(eventId, role, rows)
        : undefined,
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

  private async eligible(
    eventId: number,
    role: {
      principalId: number | null;
      ownerId: number | null;
      event: { organization_id: number | null };
    },
    rows: { active_user_id: number | null }[],
  ) {
    const active = new Set(
      rows.flatMap((r) =>
        r.active_user_id !== null ? [r.active_user_id] : [],
      ),
    );
    const [managers, assigned] = await Promise.all([
      role.event.organization_id !== null
        ? this.prisma.organization_manager.findMany({
            where: { organization_id: role.event.organization_id },
            select: { user_id: true },
          })
        : ([] as { user_id: number }[]),
      this.prisma.task_assign.findMany({
        where: {
          task: { event_id: eventId },
          status: { not: assignment_status.cancelled },
        },
        select: { user_id: true },
      }),
    ]);
    const memberIds = new Set([
      ...(role.ownerId !== null ? [role.ownerId] : []),
      ...managers.map((m) => m.user_id),
    ]);
    const ids = [
      ...new Set([...memberIds, ...assigned.map((a) => a.user_id)]),
    ].filter((id) => id !== role.principalId && !active.has(id));
    return (await this.identities(ids))
      .map((i) => ({
        ...i,
        kind: memberIds.has(i.userId) ? 'member' : 'volunteer',
      }))
      .sort((a, b) =>
        (a.firstName ?? '').localeCompare(b.firstName ?? '', 'fr'),
      );
  }

  /**
   * Désignation par le principal seul, sous verrou de l'événement. Éligible : membre de
   * l'association ou bénévole ayant une affectation non annulée sur CET événement. Aucun droit
   * sur l'association ni sur les autres événements n'en découle. Notification + e-mail (7f).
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
        let row: { id: number };
        try {
          row = await tx.event_co_organizer.create({
            data: {
              event_id: eventId,
              user_id: targetId,
              active_user_id: targetId,
              designated_by_id: user.userId,
            },
            select: { id: true },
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
        await notify(
          tx,
          [
            this.roleNotice(c.eventName, eventId, targetId, row.id, {
              kind: 'event_co_organizer_designated',
              title: 'Vous êtes co-organisateur',
              body: `Vous coordonnez désormais l'événement « ${c.eventName} » (missions, candidatures, présences, évaluations et conversation).`,
            }),
          ],
          user.userId,
        );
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
        const c = await this.principalOf(eventId, user, tx);
        const active = await tx.event_co_organizer.findFirst({
          where: { event_id: eventId, active_user_id: targetId },
          select: { id: true },
        });
        if (!active)
          throw new NotFoundException({
            statusCode: 404,
            message: "Ce compte n'est pas co-organisateur de cet événement.",
            code: 'CO_ORGANIZER_NOT_FOUND',
          });
        await tx.event_co_organizer.update({
          where: { id: active.id },
          data: {
            active_user_id: null,
            removed_at: new Date(),
            removed_by_id: user.userId,
            removal_reason: reason ?? null,
          },
        });
        await notify(
          tx,
          [
            this.roleNotice(c.eventName, eventId, targetId, active.id, {
              kind: 'event_co_organizer_removed',
              title: 'Rôle de co-organisateur retiré',
              body: `Vous n'êtes plus co-organisateur de l'événement « ${c.eventName} ». Vos droits de participant restent inchangés.`,
              details: reason ? [`Motif indiqué : ${reason}`] : undefined,
            }),
          ],
          user.userId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.coOrganizers(eventId, user);
  }

  private roleNotice(
    eventName: string,
    eventId: number,
    userId: number,
    rowId: number,
    n: {
      kind: 'event_co_organizer_designated' | 'event_co_organizer_removed';
      title: string;
      body: string;
      details?: string[];
    },
  ): NotificationInput {
    return {
      userId,
      kind: n.kind,
      title: n.title,
      body: n.body.slice(0, 500),
      link: `/event/${eventId}`,
      resourceType: 'event_co_organizer',
      resourceId: rowId,
      eventId,
      dedupeKey: `${n.kind}:${rowId}`,
      emailDetails: n.details,
      email: true,
    };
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
    const event = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { name: true },
    });
    return {
      principalId: role.principalId,
      ownerId: role.ownerId,
      eventName: (event.name ?? 'Événement').slice(0, 80),
      organization:
        role.event.organization_id !== null
          ? { id: role.event.organization_id }
          : null,
    };
  }

  /** Contexte du salon pour l'équipe (réutilisé par les services du chat). */
  isTeam(c: ChatRoomContext) {
    return !!c.access.role && TEAM_ROLES.includes(c.access.role);
  }
}
