import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { user_role } from 'prisma/generated/prisma/enums';

/** Utilisateur authentifié tel que placé dans `req.user` par l'AuthGuard. */
export interface AuthUser {
  userId: number;
  role: user_role;
}

/** Données minimales d'une association nécessaires au contrôle des droits. */
export interface OrganizationAccessInfo {
  user_id: number;
}

/** Données minimales d'un événement nécessaires au contrôle de visibilité. */
export interface EventAccessInfo {
  is_publish: boolean;
  organization: OrganizationAccessInfo | null;
}

/**
 * Contrôles d'autorisation centralisés sur les ressources rattachées à une association.
 *
 * Modèle de droits actuel (schéma Prisma) : une association a UN seul propriétaire
 * (`organization.user_id`) — c'est la même règle que ClubService.findOneByOwner.
 * Un admin peut tout gérer. Le jour où plusieurs gestionnaires par association seront
 * modélisés, seule la méthode `isOrganizationManager` (et les `select` associés) devra évoluer.
 */
@Injectable()
export class ResourceAccessService {
  constructor(private readonly prismaService: PrismaService) {}

  isAdmin(user: AuthUser | undefined): boolean {
    return user?.role === user_role.admin;
  }

  /** Point d'extension unique : l'utilisateur gère-t-il cette association ? */
  isOrganizationManager(
    organization: OrganizationAccessInfo | null | undefined,
    user: AuthUser | undefined,
  ): boolean {
    if (!user?.userId || !organization) return false;
    return organization.user_id === user.userId;
  }

  canManage(
    organization: OrganizationAccessInfo | null | undefined,
    user: AuthUser | undefined,
  ): boolean {
    return this.isAdmin(user) || this.isOrganizationManager(organization, user);
  }

  /**
   * Un événement publié est visible par tous ; un brouillon uniquement par
   * un admin ou un gestionnaire de l'association qui le porte.
   */
  canViewEvent(event: EventAccessInfo, user: AuthUser | undefined): boolean {
    return event.is_publish || this.canManage(event.organization, user);
  }

  /** Vérifie que l'utilisateur peut gérer l'association. */
  async assertCanManageOrganization(
    organizationId: number,
    user: AuthUser | undefined,
  ) {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    if (!Number.isInteger(organizationId))
      throw new NotFoundException('Association introuvable');

    const organization = await this.prismaService.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, user_id: true },
    });
    if (!organization) throw new NotFoundException('Association introuvable');

    if (!this.canManage(organization, user)) {
      throw new ForbiddenException('Cette association ne vous appartient pas');
    }
    return organization;
  }

  /**
   * Vérifie que l'utilisateur peut gérer l'événement (via l'association qui le porte).
   * Un événement sans association n'est gérable que par un admin.
   */
  async assertCanManageEvent(eventId: number, user: AuthUser | undefined) {
    if (!user?.userId) throw new ForbiddenException('Authentification requise');
    if (!Number.isInteger(eventId))
      throw new NotFoundException('Événement introuvable');

    const event = await this.prismaService.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        organization_id: true,
        organization: { select: { user_id: true } },
      },
    });
    if (!event) throw new NotFoundException('Événement introuvable');

    if (!this.canManage(event.organization, user)) {
      throw new ForbiddenException(
        "Cet événement n'appartient pas à l'une de vos associations",
      );
    }
    return event;
  }

  /**
   * Vérifie que l'événement est consultable. Un brouillon non autorisé renvoie 404
   * (comme un événement inexistant) pour ne pas révéler son existence.
   */
  async assertCanViewEvent(eventId: number, user: AuthUser | undefined) {
    if (!Number.isInteger(eventId))
      throw new NotFoundException('Événement introuvable');

    const event = await this.prismaService.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        is_publish: true,
        organization: { select: { user_id: true } },
      },
    });
    if (!event || !this.canViewEvent(event, user))
      throw new NotFoundException('Événement introuvable');
    return event;
  }
}
