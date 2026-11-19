import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  EventCapability,
  MEMBER_CAPABILITIES,
  effectivePrincipalId,
  eventCapabilities,
} from './event-roles';
import {
  event_status,
  organization_status,
  user_role,
} from 'prisma/generated/prisma/enums';

/** Utilisateur authentifié tel que placé dans `req.user` par l'AuthGuard. */
export interface AuthUser {
  userId: number;
  role: user_role;
  /** Adresse e-mail confirmée (fournie par l'AuthGuard, relue en base à chaque requête). */
  emailVerified?: boolean;
}

export const EMAIL_NOT_VERIFIED_MESSAGE =
  'Vérifiez votre adresse e-mail pour effectuer cette action.';

/**
 * Données minimales d'une association nécessaires au contrôle des droits.
 * `organization_manager` : lignes de gestionnaires (idéalement filtrées sur l'utilisateur courant,
 * cf. `organizationAccessSelect`).
 */
export interface OrganizationAccessInfo {
  user_id: number;
  organization_manager?: { user_id: number }[];
}

/** Données minimales d'un événement nécessaires au contrôle de visibilité. */
export interface EventAccessInfo {
  status: event_status;
  organization:
    | (OrganizationAccessInfo & { status: organization_status })
    | null;
}

/** Rôle d'un utilisateur dans une association. */
export type OrganizationMemberRole = 'owner' | 'manager';

/**
 * Contrôles d'autorisation centralisés sur les ressources rattachées à une association.
 *
 * Modèle de droits (jalons 2a/2c) — aucun rôle « organisateur » : un même compte est bénévole
 * et, s'il est membre d'une association, organisateur pour elle seule :
 *  - propriétaire unique : `organization.user_id` ;
 *  - gestionnaires : table `organization_manager` (le propriétaire n'y figure jamais) ;
 *  - « gérer » l'association (modifier, gérer ses événements) = propriétaire OU gestionnaire ;
 *  - actions réservées au propriétaire (inviter, archiver, transférer) : `assertOrganizationOwner` ;
 *  - un admin peut tout gérer.
 */
@Injectable()
export class ResourceAccessService {
  constructor(private readonly prismaService: PrismaService) {}

  /**
   * `select` Prisma des données d'accès d'une association, gestionnaires filtrés sur
   * l'utilisateur courant (aucune liste de membres chargée inutilement).
   */
  static organizationAccessSelect(user: AuthUser | undefined) {
    return {
      user_id: true,
      status: true,
      organization_manager: {
        where: { user_id: user?.userId ?? -1 },
        select: { user_id: true },
      },
    } as const;
  }

  /**
   * 403 EMAIL_NOT_VERIFIED si l'adresse e-mail de l'utilisateur n'est pas confirmée.
   * Utilise `emailVerified` fourni par l'AuthGuard ; s'il est absent, l'état est relu en base.
   */
  async assertEmailVerified(
    user: Pick<AuthUser, 'userId' | 'emailVerified'> | undefined,
  ): Promise<void> {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    if (user.emailVerified === true) return;
    const verified =
      user.emailVerified === false
        ? false
        : !!(
            await this.prismaService.user.findUnique({
              where: { id: user.userId },
              select: { email_verified_at: true },
            })
          )?.email_verified_at;
    if (!verified) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: EMAIL_NOT_VERIFIED_MESSAGE,
        code: 'EMAIL_NOT_VERIFIED',
      });
    }
  }

  /** Filtre Prisma : associations dont l'utilisateur est propriétaire OU gestionnaire. */
  /**
   * Lot 7f : événements délégués à un compte (co-organisateur actif, ou principal délégué par
   * transfert) : coordination de CET événement seulement.
   */
  static delegatedEventsWhere(userId: number) {
    return {
      OR: [
        { co_organizers: { some: { active_user_id: userId } } },
        { principal_organizer_id: userId, principal_delegated: true },
      ],
    };
  }

  /** Compte délégué d'au moins un événement (affichage de l'espace organisateur seulement). */
  async hasEventDelegation(userId: number): Promise<boolean> {
    const count = await this.prismaService.event.count({
      where: ResourceAccessService.delegatedEventsWhere(userId),
    });
    return count > 0;
  }

  /** Capacités affichées au client (l'API revérifie chaque action). Admin : capacités membre hors évaluations. */
  async eventCapabilitiesFor(eventId: number, user: AuthUser | undefined) {
    if (!user?.userId) return [] as EventCapability[];
    const role = await this.eventRole(eventId, user.userId);
    const caps = new Set(role?.capabilities ?? []);
    if (this.isAdmin(user))
      MEMBER_CAPABILITIES.filter((c) => c !== 'reviews').forEach((c) =>
        caps.add(c),
      );
    return [...caps];
  }

  static managedOrganizationsWhere(userId: number) {
    return {
      OR: [
        { user_id: userId },
        { organization_manager: { some: { user_id: userId } } },
      ],
    };
  }

  /**
   * Activité organisateur (BL-IDENT-01) : propriétaire ou gestionnaire d'au moins une
   * association, quel que soit son état. Sert uniquement à l'affichage de l'espace
   * organisateur : chaque action reste contrôlée association par association.
   */
  async isOrganizer(userId: number): Promise<boolean> {
    const count = await this.prismaService.organization.count({
      where: ResourceAccessService.managedOrganizationsWhere(userId),
    });
    return count > 0;
  }

  isAdmin(user: AuthUser | undefined): boolean {
    return user?.role === user_role.admin;
  }

  isOrganizationOwner(
    organization: OrganizationAccessInfo | null | undefined,
    user: AuthUser | undefined,
  ): boolean {
    if (!user?.userId || !organization) return false;
    return organization.user_id === user.userId;
  }

  /** Propriétaire OU gestionnaire de l'association. */
  isOrganizationManager(
    organization: OrganizationAccessInfo | null | undefined,
    user: AuthUser | undefined,
  ): boolean {
    if (!user?.userId || !organization) return false;
    return (
      this.isOrganizationOwner(organization, user) ||
      (organization.organization_manager ?? []).some(
        (m) => m.user_id === user.userId,
      )
    );
  }

  canManage(
    organization: OrganizationAccessInfo | null | undefined,
    user: AuthUser | undefined,
  ): boolean {
    return this.isAdmin(user) || this.isOrganizationManager(organization, user);
  }

  /**
   * Un événement sorti du brouillon (publié, en cours, terminé ou annulé) d'une association
   * active est consultable par tous ; un brouillon ou l'événement d'une association non active
   * uniquement par un admin ou un membre (propriétaire/gestionnaire) de l'association.
   */
  canViewEvent(event: EventAccessInfo, user: AuthUser | undefined): boolean {
    const organizationActive =
      !event.organization ||
      event.organization.status === organization_status.active;
    return (
      (event.status !== event_status.draft && organizationActive) ||
      this.canManage(event.organization, user)
    );
  }

  /** Rôle de l'utilisateur dans l'association, ou null s'il n'en est pas membre. */
  async getOrganizationRole(
    organizationId: number,
    userId: number,
  ): Promise<OrganizationMemberRole | null> {
    const organization = await this.prismaService.organization.findUnique({
      where: { id: organizationId },
      select: {
        user_id: true,
        organization_manager: {
          where: { user_id: userId },
          select: { user_id: true },
        },
      },
    });
    if (!organization) return null;
    if (organization.user_id === userId) return 'owner';
    return organization.organization_manager.length > 0 ? 'manager' : null;
  }

  /** Charge l'association avec les données d'accès ; 404 si elle n'existe pas. */
  private async loadOrganization(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    if (!Number.isInteger(organizationId))
      throw new NotFoundException('Association introuvable');
    const organization = await this.prismaService.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        ...ResourceAccessService.organizationAccessSelect(user),
      },
    });
    if (!organization) throw new NotFoundException('Association introuvable');
    return organization;
  }

  /** Vérifie que l'utilisateur peut gérer l'association (propriétaire, gestionnaire ou admin). */
  async assertCanManageOrganization(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    const organization = await this.loadOrganization(organizationId, user);
    if (!this.canManage(organization, user)) {
      throw new ForbiddenException('Vous ne gérez pas cette association');
    }
    return organization;
  }

  /**
   * Vérifie que l'utilisateur est membre (propriétaire ou gestionnaire) de l'association.
   * Contrairement à `assertCanManageOrganization`, un admin non membre est refusé.
   */
  async assertOrganizationMember(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    const organization = await this.loadOrganization(organizationId, user);
    if (!this.isOrganizationManager(organization, user)) {
      throw new ForbiddenException(
        "Vous n'êtes pas membre de cette association",
      );
    }
    return organization;
  }

  /** Vérifie que l'utilisateur est le propriétaire de l'association (admin exclu). */
  async assertOrganizationOwner(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    const organization = await this.loadOrganization(organizationId, user);
    if (!this.isOrganizationOwner(organization, user)) {
      throw new ForbiddenException(
        "Action réservée au propriétaire de l'association",
      );
    }
    return organization;
  }

  /** 409 si l'association n'est pas active (archivée ou suspendue) ; 404 si inexistante. */
  async assertOrganizationActive(organizationId: number) {
    if (!Number.isInteger(organizationId))
      throw new NotFoundException('Association introuvable');
    const organization = await this.prismaService.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, status: true },
    });
    if (!organization) throw new NotFoundException('Association introuvable');
    if (organization.status !== organization_status.active) {
      throw new ConflictException(
        organization.status === organization_status.suspended
          ? 'Cette association est suspendue'
          : 'Cette association est archivée',
      );
    }
    return organization;
  }

  /**
   * Rôle événementiel réel d'un compte (lot 7a) : appartenance à l'association, principal
   * effectif, co-organisateur actif et capacités qui en découlent (`event-roles.ts`). Null si
   * l'événement n'existe pas. Aucune capacité d'admin ici : voir `assertCanManageEvent`.
   */
  async eventRole(
    eventId: number,
    userId: number,
    db: Prisma.TransactionClient | PrismaService = this.prismaService,
  ) {
    if (!Number.isInteger(eventId)) return null;
    const event = await db.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        organization_id: true,
        principal_organizer_id: true,
        principal_delegated: true,
        organization: {
          select: {
            user_id: true,
            status: true,
            organization_manager: {
              where: { user_id: userId },
              select: { user_id: true },
            },
          },
        },
        co_organizers: {
          where: { active_user_id: userId },
          select: { id: true },
        },
      },
    });
    if (!event) return null;
    const org = event.organization;
    const ownerId = org?.user_id ?? null;
    const stored = event.principal_organizer_id ?? null;
    const managerIds = (org?.organization_manager ?? []).map((m) => m.user_id);
    // Principal membre autre que le compte courant : appartenance relue
    if (
      org &&
      stored !== null &&
      stored !== ownerId &&
      stored !== userId &&
      !event.principal_delegated &&
      (await db.organization_manager.count({
        where: { organization_id: event.organization_id!, user_id: stored },
      })) > 0
    )
      managerIds.push(stored);
    const principalId = effectivePrincipalId(
      stored,
      !!event.principal_delegated,
      ownerId,
      managerIds,
    );
    const isMember =
      !!org && (ownerId === userId || managerIds.includes(userId));
    const isCoOrganizer = (event.co_organizers ?? []).length > 0;
    return {
      event,
      ownerId,
      principalId,
      isMember,
      isCoOrganizer,
      capabilities: eventCapabilities({
        userId,
        isMember,
        isCoOrganizer,
        principalId,
      }),
    };
  }

  /**
   * Vérifie une capacité sur l'événement (point d'entrée unique des services métier).
   * `edit` (défaut) : propriétaire, gestionnaire ou admin, comme avant le lot 7a. Capacités de
   * coordination (`tasks`, `applications`, `attendance`, `reviews`) : aussi le principal et les
   * co-organisateurs actifs de CET événement. Capacités du principal : principal effectif seul.
   * Un événement sans association n'est gérable que par un admin.
   */
  async assertCanManageEvent(
    eventId: number,
    user: AuthUser | undefined,
    capability: EventCapability = 'edit',
  ) {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    const role = await this.eventRole(eventId, user.userId);
    if (!role) throw new NotFoundException('Événement introuvable');
    const adminAllowed =
      this.isAdmin(user) &&
      MEMBER_CAPABILITIES.includes(capability) &&
      capability !== 'reviews';
    if (!adminAllowed && !role.capabilities.has(capability)) {
      throw new ForbiddenException(
        role.isMember || role.isCoOrganizer
          ? "Action réservée à l'organisateur principal de l'événement"
          : "Cet événement n'appartient pas à l'une de vos associations",
      );
    }
    const { event, ...rest } = role;
    return { ...event, ...rest };
  }

  /**
   * Vérifie que l'événement est consultable. Un événement non visible renvoie 404
   * (comme un événement inexistant) pour ne pas révéler son existence.
   */
  async assertCanViewEvent(eventId: number, user: AuthUser | undefined) {
    if (!Number.isInteger(eventId))
      throw new NotFoundException('Événement introuvable');

    const event = await this.prismaService.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        status: true,
        organization: {
          select: ResourceAccessService.organizationAccessSelect(user),
        },
      },
    });
    if (!event || !this.canViewEvent(event, user))
      throw new NotFoundException('Événement introuvable');
    return event;
  }
}
