import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateClubDto } from './dto/create-club.dto';
import { DEFAULT_DOMAIN_NAME } from 'src/domain/domain.constants';
import { UpdateClubDto } from './dto/update-club.dto';
import { PrismaService } from 'prisma/prisma.service';
import { AddressService } from '../address/address.service';
import { DomainService } from '../domain/domain.service';
import type { organization, Prisma } from 'prisma/generated/prisma/client';
import {
  organization_status,
  organization_verification,
  user_role,
  image_asset_purpose,
} from 'prisma/generated/prisma/enums';
import { imageView } from 'src/image-asset/image-asset.service';
import { UserService } from '../user/user.service';
import {
  AdminClubSummary,
  ClubResponse,
  MyClubResponse,
  PublicClubResponse,
} from './interfaces/clubResponse';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AdminClubQueryDto } from './dto/membership.dto';
import { ClubNotificationService } from './club-notification.service';
import { organizationNotice, organizationTeam } from './organization-notice';

/** Champs communs des réponses « association » (liste, détail). */
const CLUB_SELECT = {
  id: true,
  name: true,
  demo_key: true,
  description: true,
  status: true,
  verification: true,
  user_id: true,
  address: {
    select: {
      id: true,
      num: true,
      street: true,
      city: true,
      postal_code: true,
      country: true,
    },
  },
  domain_organization: { select: { domain_name: true } },
  media_association: {
    where: { event_id: null },
    select: { id: true, title: true, url: true },
    orderBy: { id: 'asc' },
  },
  // Logo et couverture téléversés EN SERVICE (une image par usage)
  images: {
    where: { active_slot: { not: null } },
    select: {
      id: true,
      purpose: true,
      status: true,
      storage_key: true,
      width: true,
      height: true,
      variants: true,
    },
  },
} as const satisfies Prisma.organizationSelect;

type ClubRow = Prisma.organizationGetPayload<{ select: typeof CLUB_SELECT }>;

const toClubResponse = (club: ClubRow): ClubResponse => {
  const { domain_organization, media_association, images, demo_key, ...rest } =
    club;
  const image = (purpose: image_asset_purpose) => {
    const row = images.find((i) => i.purpose === purpose);
    return row ? imageView(row) : null;
  };
  return {
    ...rest,
    demo: !!demo_key,
    domains: domain_organization.map((domain) => domain.domain_name),
    // Anciennes images par URL : affichées seulement à défaut d'image téléversée
    medias: media_association,
    logo: image(image_asset_purpose.organization_logo),
    cover: image(image_asset_purpose.organization_cover),
  };
};

/**
 * Associations (lot 2a) : création, fiche, modification, cycle de vie (archivage,
 * réactivation) et administration (vérification, suspension). Équipe, invitations et
 * transferts : ClubMembershipService.
 */
@Injectable()
export class ClubService {
  constructor(
    private prismaService: PrismaService,
    private addressService: AddressService,
    private domainService: DomainService,
    private userService: UserService,
    private resourceAccess: ResourceAccessService,
    private notifications: ClubNotificationService,
  ) {}

  // ───────────────────────────── Création / lecture ─────────────────────────────

  /**
   * Le créateur devient propriétaire ; l'association est active et non vérifiée.
   * 403 EMAIL_NOT_VERIFIED si l'adresse e-mail du créateur n'est pas confirmée.
   */
  async create(
    createClubDto: CreateClubDto,
    userId: number,
    emailVerified?: boolean,
  ) {
    await this.resourceAccess.assertEmailVerified({ userId, emailVerified });
    // `is_public` (déprécié) est ignoré : le statut est géré par le cycle de vie.
    const {
      address,
      domains,
      is_public: _ignoredIsPublic,
      ...rest
    } = createClubDto;

    //création de l'address pour obtenir un id
    const createdAddress = await this.addressService.create(address);
    // Domaines existants, sinon le domaine par défaut (garanti par migration)
    const clubDomains =
      domains && domains.length > 0 ? domains : [DEFAULT_DOMAIN_NAME];
    for (const domain of clubDomains) {
      await this.domainService.findOne(domain); // lève NotFoundException si le domaine n'existe pas
    }

    return this.prismaService.organization.create({
      data: {
        ...rest,
        status: organization_status.active,
        verification: organization_verification.unverified,
        user: { connect: { id: userId } },
        address: { connect: { id: createdAddress.id } },
        domain_organization: {
          create: clubDomains.map((domain) => ({ domain_name: domain })),
        },
      },
      select: {
        id: true,
        name: true,
        description: true,
        status: true,
        verification: true,
        created_at: true,
        updated_at: true,
        user: { select: { id: true, role: true } },
        address: true,
        domain_organization: true,
        media_association: true,
      },
    });
  }

  /** Liste d'administration (admin), filtrable par statut et vérification. */
  async findAll(filters: AdminClubQueryDto = {}): Promise<AdminClubSummary[]> {
    return this.prismaService.organization.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.verification ? { verification: filters.verification } : {}),
      },
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        name: true,
        status: true,
        verification: true,
        verified_at: true,
        suspended_at: true,
        suspension_reason: true,
        created_at: true,
        address: { select: { city: true, postal_code: true } },
        user: { select: { id: true, mail: true } },
        _count: { select: { event: true } },
      },
    });
  }

  /** Associations dont l'utilisateur est propriétaire ou gestionnaire (tous statuts). */
  async findMine(userId: number): Promise<MyClubResponse[]> {
    const clubs = await this.prismaService.organization.findMany({
      where: {
        OR: [
          { user_id: userId },
          { organization_manager: { some: { user_id: userId } } },
        ],
      },
      orderBy: { created_at: 'desc' },
      select: {
        ...CLUB_SELECT,
        archived_at: true,
        suspended_at: true,
        suspension_reason: true,
      },
    });
    return clubs.map((club) => {
      const { archived_at, suspended_at, suspension_reason, ...base } = club;
      return {
        ...toClubResponse(base),
        archived_at,
        suspended_at,
        suspension_reason,
        myRole: club.user_id === userId ? 'owner' : 'manager',
      };
    });
  }

  /** Compatibilité (GET /club/list/:id, EventService) : délègue à findMine. */
  async findAllByOwner(userId: number): Promise<MyClubResponse[]> {
    return this.findMine(userId);
  }

  /** Lecture brute d'une association (usage interne, sans contrôle de statut). */
  async findOne(id: number): Promise<ClubResponse> {
    const club = await this.prismaService.organization.findUnique({
      where: { id },
      select: CLUB_SELECT,
    });
    if (!club) {
      throw new NotFoundException('Club not found');
    }
    return toClubResponse(club);
  }

  /**
   * Fiche publique : une association non active est introuvable (404), sauf pour ses
   * membres et les admins.
   */
  async findPublic(
    id: number,
    user: AuthUser | undefined,
  ): Promise<PublicClubResponse> {
    const club = await this.prismaService.organization.findUnique({
      where: { id },
      select: {
        ...CLUB_SELECT,
        suspension_reason: true,
        organization_manager: {
          where: { user_id: user?.userId ?? -1 },
          select: { user_id: true },
        },
        organization_ownership_transfer: {
          where: { status: 'pending' },
          select: { id: true, to_user_id: true, created_at: true },
          take: 1,
        },
      },
    });
    if (!club) throw new NotFoundException('Club not found');

    const {
      organization_manager,
      organization_ownership_transfer,
      suspension_reason,
      ...base
    } = club;
    const isAdmin = this.resourceAccess.isAdmin(user);
    const myRole = this.resourceAccess.isOrganizationOwner(club, user)
      ? 'owner'
      : organization_manager.length > 0
        ? 'manager'
        : null;
    if (club.status !== organization_status.active && !myRole && !isAdmin) {
      throw new NotFoundException('Club not found');
    }
    const response: PublicClubResponse = { ...toClubResponse(base), myRole };
    // Informations internes : jamais exposées au public
    if (myRole || isAdmin) response.suspension_reason = suspension_reason;
    if (myRole === 'owner' || isAdmin) {
      response.pendingTransfer = organization_ownership_transfer[0] ?? null;
    }
    return response;
  }

  // ───────────────────────────── Modification / cycle de vie ─────────────────────────────

  /**
   * Compatibilité (tests d'intégration historiques) : vérifie que l'utilisateur gère
   * l'association (propriétaire, gestionnaire ou admin).
   */
  async findOneByOwner(id: number, userId: number, userRole: user_role) {
    return this.resourceAccess.assertCanManageOrganization(id, {
      userId,
      role: userRole,
    });
  }

  /** Propriétaire, gestionnaire ou admin. Association suspendue : 403 (sauf admin). */
  async update(
    id: number,
    updateClubDto: UpdateClubDto,
    user: AuthUser,
  ): Promise<organization> {
    const club = await this.resourceAccess.assertCanManageOrganization(
      id,
      user,
    );
    if (
      club.status === organization_status.suspended &&
      !this.resourceAccess.isAdmin(user)
    ) {
      throw new ForbiddenException(
        'Association suspendue : modification impossible',
      );
    }
    const {
      domains,
      address,
      is_public: _ignoredIsPublic,
      ...clubData
    } = updateClubDto;

    const clubDomains =
      domains && domains.length > 0 ? domains : [DEFAULT_DOMAIN_NAME];
    // On ne modifie que l'adresse rattachée au club : l'id éventuellement transmis est ignoré
    const { id: _ignoredAddressId, ...addressData } = (address ??
      {}) as Partial<typeof address>;

    return this.prismaService.organization.update({
      where: { id },
      data: {
        ...clubData,
        domain_organization: {
          deleteMany: {},
          create: clubDomains.map((domain) => ({ domain_name: domain })),
        },
        ...(address ? { address: { update: addressData } } : {}),
      },
    });
  }

  /**
   * Archivage par le propriétaire. 409 si des événements publiés sont à venir
   * (liste renvoyée dans `events`), 403 si l'association est suspendue.
   */
  async archive(id: number, user: AuthUser) {
    const club = await this.resourceAccess.assertOrganizationOwner(id, user);
    if (club.status === organization_status.suspended) {
      throw new ForbiddenException('Association suspendue');
    }
    if (club.status === organization_status.archived) {
      return this.lifecycleState(id);
    }
    const now = new Date();
    const upcoming = await this.prismaService.event.findMany({
      where: {
        organization_id: id,
        status: { in: ['published', 'in_progress'] },
        OR: [{ start: { gte: now } }, { end: { gte: now } }],
      },
      select: { id: true, name: true, start: true },
      orderBy: { start: 'asc' },
    });
    if (upcoming.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message:
          'Impossible d’archiver : des événements publiés sont à venir. Annulez-les ou attendez leur fin.',
        events: upcoming,
      });
    }
    await this.prismaService.organization.updateMany({
      where: { id, status: organization_status.active },
      data: { status: organization_status.archived, archived_at: now },
    });
    return this.lifecycleState(id);
  }

  /** Compatibilité DELETE /club/:id : archive l'association. */
  async remove(id: number, user: AuthUser) {
    return this.archive(id, user);
  }

  /** Réactivation par le propriétaire : archived → active ; suspended → 403. */
  async reactivate(id: number, user: AuthUser) {
    const club = await this.resourceAccess.assertOrganizationOwner(id, user);
    if (club.status === organization_status.suspended) {
      throw new ForbiddenException(
        'Association suspendue : seule l’administration peut la réactiver',
      );
    }
    await this.prismaService.organization.updateMany({
      where: { id, status: organization_status.archived },
      data: { status: organization_status.active, archived_at: null },
    });
    return this.lifecycleState(id);
  }

  private lifecycleState(id: number) {
    return this.prismaService.organization.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        status: true,
        verification: true,
        archived_at: true,
        suspended_at: true,
        suspension_reason: true,
      },
    });
  }

  // ───────────────────────────── Administration ─────────────────────────────

  private async assertExists(id: number) {
    const club = await this.prismaService.organization.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!club) throw new NotFoundException('Association introuvable');
    return club;
  }

  async setVerification(id: number, verified: boolean) {
    await this.assertExists(id);
    const target = verified
      ? organization_verification.verified
      : organization_verification.unverified;
    await this.prismaService.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organization WHERE id = ${id} FOR UPDATE`;
      const before = await tx.organization.findUniqueOrThrow({
        where: { id },
        select: { verification: true },
      });
      await tx.organization.update({
        where: { id },
        data: verified
          ? { verification: target, verified_at: new Date() }
          : { verification: target, verified_at: null },
      });
      if (before.verification === target) return;
      const team = await organizationTeam(tx, id);
      await organizationNotice(tx, id, team.ids, {
        kind: 'organization_verification_changed',
        title: verified ? 'Association vérifiée' : 'Vérification retirée',
        body: verified
          ? `« ${team.name} » est désormais signalée comme association vérifiée.`
          : `La vérification de « ${team.name} » a été retirée par l’administration.`,
        link: `/club/${id}/gestion`,
        dedupeKey: `org-verification:${id}:${target}:${Date.now()}`,
      });
    });
    return this.lifecycleState(id);
  }

  async suspend(id: number, reason: string) {
    await this.assertExists(id);
    await this.prismaService.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id },
        data: {
          status: organization_status.suspended,
          suspended_at: new Date(),
          suspension_reason: reason.trim(),
        },
      });
      // Motif réservé à l'e-mail direct du propriétaire
      const team = await organizationTeam(tx, id);
      await organizationNotice(tx, id, team.ids, {
        kind: 'organization_status_changed',
        title: 'Association suspendue',
        body: `« ${team.name} » est suspendue par l’administration : ses actions sont bloquées.`,
        link: `/club/${id}/gestion`,
        dedupeKey: `org-status:${id}:suspended:${Date.now()}`,
      });
    });
    void this.notifications.suspensionChanged(id, true);
    return this.lifecycleState(id);
  }

  async unsuspend(id: number) {
    const club = await this.assertExists(id);
    if (club.status !== organization_status.suspended) {
      throw new ConflictException("Cette association n'est pas suspendue");
    }
    await this.prismaService.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id },
        data: {
          status: organization_status.active,
          suspended_at: null,
          suspension_reason: null,
          archived_at: null,
        },
      });
      const team = await organizationTeam(tx, id);
      await organizationNotice(tx, id, team.ids, {
        kind: 'organization_status_changed',
        title: 'Suspension levée',
        body: `« ${team.name} » est de nouveau active.`,
        link: `/club/${id}/gestion`,
        dedupeKey: `org-status:${id}:active:${Date.now()}`,
      });
    });
    void this.notifications.suspensionChanged(id, false);
    return this.lifecycleState(id);
  }
}
