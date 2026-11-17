import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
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
  ownership_transfer_status,
  user_role,
} from 'prisma/generated/prisma/enums';
import { UserService } from '../user/user.service';
import {
  AdminClubSummary,
  ClubInvitationResponse,
  ClubMemberResponse,
  ClubResponse,
  MyClubResponse,
  MyInvitationResponse,
  MyTransferResponse,
  OwnershipTransferResponse,
  PublicClubResponse,
} from './interfaces/clubResponse';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { AdminClubQueryDto } from './dto/membership.dto';
import { ClubNotificationService } from './club-notification.service';
import { notify, type NotificationInput } from 'src/notification/notify';

type Tx = Prisma.TransactionClient;
type OrgNotice = Pick<
  NotificationInput,
  'kind' | 'title' | 'body' | 'link' | 'dedupeKey'
>;

/** Propriétaire et gestionnaires actifs d'une association. */
async function organizationTeam(tx: Tx, organizationId: number) {
  const org = await tx.organization.findUnique({
    where: { id: organizationId },
    select: {
      name: true,
      user: { select: { id: true, deleted_at: true } },
      organization_manager: {
        select: { user: { select: { id: true, deleted_at: true } } },
      },
    },
  });
  if (!org) return { name: 'Association', ids: [] as number[] };
  const people = [org.user, ...org.organization_manager.map((m) => m.user)];
  return {
    name: org.name,
    ids: [...new Set(people.filter((u) => !u.deleted_at).map((u) => u.id))],
  };
}

const organizationName = async (tx: Tx, id: number) =>
  (
    await tx.organization.findUniqueOrThrow({
      where: { id },
      select: { name: true },
    })
  ).name;

/**
 * Notifications internes du cycle de vie d'une association (lot 5c), écrites dans la
 * transaction métier. L'e-mail reste l'e-mail direct existant (ClubNotificationService) ;
 * seule la vérification, sans e-mail direct, passe par l'outbox (information facultative).
 */
function organizationNotice(
  tx: Tx,
  organizationId: number,
  userIds: number[],
  notice: OrgNotice,
  actorId?: number,
) {
  return notify(
    tx,
    userIds.map((userId) => ({
      ...notice,
      userId,
      resourceType: 'organization',
      resourceId: organizationId,
      eventId: null,
    })),
    actorId,
  );
}

/** Durée de validité d'une invitation de gestionnaire. */
export const INVITATION_TTL_DAYS = 7;

/** Champs communs des réponses « association » (liste, détail). */
const CLUB_SELECT = {
  id: true,
  name: true,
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
} as const satisfies Prisma.organizationSelect;

/** Invitation encore utilisable (ni acceptée, ni refusée, ni révoquée, non expirée). */
const pendingInvitationWhere = (now: Date) =>
  ({
    accepted_at: null,
    declined_at: null,
    revoked_at: null,
    expires_at: { gt: now },
  }) satisfies Prisma.organization_invitationWhereInput;

type ClubRow = Prisma.organizationGetPayload<{ select: typeof CLUB_SELECT }>;

const toClubResponse = (club: ClubRow): ClubResponse => {
  const { domain_organization, media_association, ...rest } = club;
  return {
    ...rest,
    domains: domain_organization.map((domain) => domain.domain_name),
    medias: media_association,
  };
};

const normalizeMail = (mail: string) => mail.trim().toLowerCase();

const profileName = (profil: { first_name: string; last_name: string }[]) => ({
  first_name: profil[0]?.first_name ?? null,
  last_name: profil[0]?.last_name ?? null,
});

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
      media,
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
    const DEFAULT_CLUB_IMAGE_URL =
      'https://www.bing.com/th/id/OIP.hhG7Yv-MdGWW_ZPqs18FlAHaCl?w=417&h=211&c=8&rs=1&qlt=90&o=6&dpr=1.2&pid=3.1&rm=2';
    const mediaUrls =
      media && media.length > 0 ? media : [DEFAULT_CLUB_IMAGE_URL];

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
        media_association: {
          create: mediaUrls.map((url, index) => ({
            title: `Image ${index + 1} du club`,
            url,
          })),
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
      media,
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
        ...(media && media.length > 0
          ? {
              media_association: {
                deleteMany: { event_id: null },
                create: media.map((url, index) => ({
                  title: `Image ${index + 1} du club`,
                  url,
                })),
              },
            }
          : {}),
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

  // ───────────────────────────── Gestionnaires ─────────────────────────────

  /** Propriétaire + gestionnaires. E-mails visibles du seul propriétaire (et d'un admin). */
  async getManagers(id: number, user: AuthUser): Promise<ClubMemberResponse[]> {
    await this.resourceAccess.assertCanManageOrganization(id, user);
    const club = await this.prismaService.organization.findUniqueOrThrow({
      where: { id },
      select: {
        user_id: true,
        user: {
          select: {
            id: true,
            mail: true,
            profil: { select: { first_name: true, last_name: true } },
          },
        },
        organization_manager: {
          orderBy: { created_at: 'asc' },
          select: {
            created_at: true,
            user: {
              select: {
                id: true,
                mail: true,
                profil: { select: { first_name: true, last_name: true } },
              },
            },
          },
        },
      },
    });
    const showMail =
      club.user_id === user.userId || this.resourceAccess.isAdmin(user);
    const owner: ClubMemberResponse = {
      userId: club.user.id,
      role: 'owner',
      ...profileName(club.user.profil),
      ...(showMail ? { mail: club.user.mail } : {}),
      since: null,
    };
    const managers = club.organization_manager.map(
      (m): ClubMemberResponse => ({
        userId: m.user.id,
        role: 'manager',
        ...profileName(m.user.profil),
        ...(showMail ? { mail: m.user.mail } : {}),
        since: m.created_at,
      }),
    );
    return [owner, ...managers];
  }

  /** Le propriétaire retire un gestionnaire, ou un gestionnaire quitte l'association. */
  async removeManager(id: number, targetUserId: number, user: AuthUser) {
    const club = await this.resourceAccess.assertOrganizationMember(id, user);
    const isOwner = this.resourceAccess.isOrganizationOwner(club, user);
    if (!isOwner && targetUserId !== user.userId) {
      throw new ForbiddenException(
        'Seul le propriétaire peut retirer un autre gestionnaire',
      );
    }
    if (targetUserId === club.user_id) {
      throw new BadRequestException(
        'Le propriétaire ne peut pas quitter son association : transférez-la d’abord',
      );
    }
    return this.prismaService.$transaction(async (tx) => {
      const { count } = await tx.organization_manager.deleteMany({
        where: { organization_id: id, user_id: targetUserId },
      });
      if (count === 0) throw new NotFoundException('Gestionnaire introuvable');
      // Un transfert en attente vers ce gestionnaire devient caduc
      await tx.organization_ownership_transfer.updateMany({
        where: {
          organization_id: id,
          to_user_id: targetUserId,
          status: ownership_transfer_status.pending,
        },
        data: {
          status: ownership_transfer_status.cancelled,
          decided_at: new Date(),
        },
      });
      return { organizationId: id, userId: targetUserId, removed: true };
    });
  }

  // ───────────────────────────── Invitations ─────────────────────────────

  async listInvitations(
    id: number,
    user: AuthUser,
  ): Promise<ClubInvitationResponse[]> {
    await this.resourceAccess.assertOrganizationOwner(id, user);
    return this.prismaService.organization_invitation.findMany({
      where: { organization_id: id, ...pendingInvitationWhere(new Date()) },
      orderBy: { created_at: 'desc' },
      select: { id: true, mail: true, expires_at: true, created_at: true },
    });
  }

  async createInvitation(
    id: number,
    rawMail: string,
    user: AuthUser,
  ): Promise<ClubInvitationResponse> {
    await this.resourceAccess.assertOrganizationOwner(id, user);
    await this.resourceAccess.assertOrganizationActive(id);
    const mail = normalizeMail(rawMail);
    const now = new Date();

    const invitation = await this.prismaService.$transaction(async (tx) => {
      // Verrou sur l'association : sérialise les invitations concurrentes
      await tx.$queryRaw`SELECT id FROM organization WHERE id = ${id} FOR UPDATE`;

      // Collation insensible à la casse : comparaison directe des e-mails
      const alreadyMember = await tx.organization.count({
        where: {
          id,
          OR: [
            { user: { mail } },
            { organization_manager: { some: { user: { mail } } } },
          ],
        },
      });
      if (alreadyMember > 0) {
        throw new ConflictException(
          'Cette personne est déjà membre de l’association',
        );
      }
      const pending = await tx.organization_invitation.count({
        where: { organization_id: id, mail, ...pendingInvitationWhere(now) },
      });
      if (pending > 0) {
        throw new ConflictException(
          'Une invitation est déjà en attente pour cet e-mail',
        );
      }
      const created = await tx.organization_invitation.create({
        data: {
          organization_id: id,
          mail,
          invited_by_id: user.userId,
          expires_at: new Date(
            now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
          ),
        },
        select: { id: true, mail: true, expires_at: true, created_at: true },
      });
      // Compte existant pour cette adresse : notification interne en plus de l'e-mail
      const invitee = await tx.user.findFirst({
        where: { mail, deleted_at: null },
        select: { id: true },
      });
      if (invitee) {
        await organizationNotice(
          tx,
          id,
          [invitee.id],
          {
            kind: 'organization_invitation',
            title: 'Invitation à gérer une association',
            body: `Vous êtes invité(e) à rejoindre l’équipe de « ${await organizationName(tx, id)} ».`,
            link: '/invitations',
            dedupeKey: `org-invitation:${created.id}`,
          },
          user.userId,
        );
      }
      return created;
    });
    // E-mail après persistance (lien vers /invitations, sans jeton : l'acceptation exige
    // d'être connecté avec ce même e-mail, vérifié)
    void this.notifications.invitationCreated(invitation.id);
    return invitation;
  }

  async revokeInvitation(id: number, invitationId: number, user: AuthUser) {
    await this.resourceAccess.assertOrganizationOwner(id, user);
    const invitation =
      await this.prismaService.organization_invitation.findFirst({
        where: { id: invitationId, organization_id: id },
        select: { id: true },
      });
    if (!invitation) throw new NotFoundException('Invitation introuvable');
    const { count } =
      await this.prismaService.organization_invitation.updateMany({
        where: {
          id: invitationId,
          accepted_at: null,
          declined_at: null,
          revoked_at: null,
        },
        data: { revoked_at: new Date() },
      });
    if (count === 0) throw new ConflictException('Invitation déjà traitée');
    return { id: invitationId, revoked: true };
  }

  private async currentUserMail(userId: number): Promise<string> {
    const me = await this.prismaService.user.findUnique({
      where: { id: userId },
      select: { mail: true },
    });
    if (!me) throw new ForbiddenException('Utilisateur introuvable');
    return normalizeMail(me.mail);
  }

  async myInvitations(user: AuthUser): Promise<MyInvitationResponse[]> {
    const mail = await this.currentUserMail(user.userId);
    const invitations =
      await this.prismaService.organization_invitation.findMany({
        where: {
          mail,
          ...pendingInvitationWhere(new Date()),
          organization: { status: organization_status.active },
        },
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          expires_at: true,
          created_at: true,
          organization: { select: { id: true, name: true } },
          invited_by: {
            select: {
              profil: { select: { first_name: true, last_name: true } },
            },
          },
        },
      });
    return invitations.map(({ invited_by, ...rest }) => ({
      ...rest,
      invited_by: profileName(invited_by.profil),
    }));
  }

  /**
   * Charge une invitation destinée à l'utilisateur courant et vérifie qu'elle est
   * encore utilisable : 404 inexistante, 403 autre destinataire, 409 déjà traitée, 410 expirée.
   */
  private async loadInvitationForRecipient(
    tx: Prisma.TransactionClient,
    invitationId: number,
    user: AuthUser,
  ) {
    const invitation = await tx.organization_invitation.findUnique({
      where: { id: invitationId },
      select: {
        id: true,
        organization_id: true,
        mail: true,
        expires_at: true,
        accepted_at: true,
        declined_at: true,
        revoked_at: true,
        organization: { select: { user_id: true, status: true } },
      },
    });
    if (!invitation) throw new NotFoundException('Invitation introuvable');
    const me = await tx.user.findUnique({
      where: { id: user.userId },
      select: { mail: true },
    });
    if (!me || normalizeMail(me.mail) !== normalizeMail(invitation.mail)) {
      throw new ForbiddenException(
        'Cette invitation est destinée à une autre adresse e-mail',
      );
    }
    if (invitation.accepted_at || invitation.declined_at) {
      throw new ConflictException('Invitation déjà traitée');
    }
    if (invitation.revoked_at) {
      throw new ConflictException('Invitation révoquée');
    }
    if (invitation.expires_at.getTime() <= Date.now()) {
      throw new GoneException('Invitation expirée');
    }
    return invitation;
  }

  /** 403 EMAIL_NOT_VERIFIED si l'adresse e-mail de l'utilisateur n'est pas confirmée. */
  async acceptInvitation(invitationId: number, user: AuthUser) {
    await this.resourceAccess.assertEmailVerified(user);
    const result = await this.prismaService.$transaction(async (tx) => {
      const invitation = await this.loadInvitationForRecipient(
        tx,
        invitationId,
        user,
      );
      if (invitation.organization.status !== organization_status.active) {
        throw new ConflictException("Cette association n'est pas active");
      }
      if (invitation.organization.user_id === user.userId) {
        throw new ConflictException('Vous êtes déjà propriétaire');
      }
      // Mise à jour conditionnelle : une seule acceptation concurrente l'emporte
      const { count } = await tx.organization_invitation.updateMany({
        where: {
          id: invitationId,
          accepted_at: null,
          declined_at: null,
          revoked_at: null,
        },
        data: { accepted_at: new Date() },
      });
      if (count === 0) throw new ConflictException('Invitation déjà traitée');
      // Idempotent grâce à @@unique([organization_id, user_id])
      await tx.organization_manager.upsert({
        where: {
          organization_id_user_id: {
            organization_id: invitation.organization_id,
            user_id: user.userId,
          },
        },
        create: {
          organization_id: invitation.organization_id,
          user_id: user.userId,
        },
        update: {},
      });
      await organizationNotice(
        tx,
        invitation.organization_id,
        [invitation.organization.user_id],
        {
          kind: 'organization_invitation_answered',
          title: 'Invitation acceptée',
          body: `Une invitation à rejoindre l’équipe de « ${await organizationName(tx, invitation.organization_id)} » a été acceptée.`,
          link: `/club/${invitation.organization_id}/gestion`,
          dedupeKey: `org-invitation-answer:${invitationId}`,
        },
        user.userId,
      );
      return {
        organizationId: invitation.organization_id,
        role: 'manager' as const,
      };
    });
    void this.notifications.invitationAnswered(invitationId, true, user.userId);
    return result;
  }

  async declineInvitation(invitationId: number, user: AuthUser) {
    const result = await this.prismaService.$transaction(async (tx) => {
      const invitation = await this.loadInvitationForRecipient(
        tx,
        invitationId,
        user,
      );
      const { count } = await tx.organization_invitation.updateMany({
        where: {
          id: invitationId,
          accepted_at: null,
          declined_at: null,
          revoked_at: null,
        },
        data: { declined_at: new Date() },
      });
      if (count === 0) throw new ConflictException('Invitation déjà traitée');
      await organizationNotice(
        tx,
        invitation.organization_id,
        [invitation.organization.user_id],
        {
          kind: 'organization_invitation_answered',
          title: 'Invitation déclinée',
          body: `Une invitation à rejoindre l’équipe de « ${await organizationName(tx, invitation.organization_id)} » a été déclinée.`,
          link: `/club/${invitation.organization_id}/gestion`,
          dedupeKey: `org-invitation-answer:${invitationId}`,
        },
        user.userId,
      );
      return { id: invitationId, declined: true };
    });
    void this.notifications.invitationAnswered(
      invitationId,
      false,
      user.userId,
    );
    return result;
  }

  // ───────────────────────────── Transferts de propriété ─────────────────────────────

  async requestTransfer(
    id: number,
    toUserId: number,
    user: AuthUser,
  ): Promise<OwnershipTransferResponse> {
    await this.resourceAccess.assertOrganizationOwner(id, user);
    if (toUserId === user.userId) {
      throw new BadRequestException('Vous êtes déjà propriétaire');
    }
    const transfer = await this.prismaService.$transaction(async (tx) => {
      // Verrou : une seule demande en attente par association
      await tx.$queryRaw`SELECT id FROM organization WHERE id = ${id} FOR UPDATE`;
      const isManager = await tx.organization_manager.count({
        where: { organization_id: id, user_id: toUserId },
      });
      if (isManager === 0) {
        throw new BadRequestException(
          'Le destinataire doit être gestionnaire de l’association',
        );
      }
      const pending = await tx.organization_ownership_transfer.count({
        where: {
          organization_id: id,
          status: ownership_transfer_status.pending,
        },
      });
      if (pending > 0) {
        throw new ConflictException('Un transfert est déjà en attente');
      }
      const created = await tx.organization_ownership_transfer.create({
        data: {
          organization_id: id,
          from_user_id: user.userId,
          to_user_id: toUserId,
        },
      });
      await organizationNotice(
        tx,
        id,
        [toUserId],
        {
          kind: 'organization_transfer_requested',
          title: 'Transfert de propriété proposé',
          body: `La propriété de « ${await organizationName(tx, id)} » vous est proposée.`,
          link: '/invitations',
          dedupeKey: `org-transfer:${created.id}`,
        },
        user.userId,
      );
      return created;
    });
    void this.notifications.transferRequested(transfer.id);
    return transfer;
  }

  async cancelTransfer(id: number, user: AuthUser) {
    await this.resourceAccess.assertOrganizationOwner(id, user);
    const { count } =
      await this.prismaService.organization_ownership_transfer.updateMany({
        where: {
          organization_id: id,
          status: ownership_transfer_status.pending,
        },
        data: {
          status: ownership_transfer_status.cancelled,
          decided_at: new Date(),
        },
      });
    if (count === 0) throw new NotFoundException('Aucun transfert en attente');
    return { organizationId: id, cancelled: true };
  }

  async myTransfers(user: AuthUser): Promise<MyTransferResponse[]> {
    const transfers =
      await this.prismaService.organization_ownership_transfer.findMany({
        where: {
          to_user_id: user.userId,
          status: ownership_transfer_status.pending,
        },
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          created_at: true,
          organization: { select: { id: true, name: true } },
          from_user: {
            select: {
              id: true,
              profil: { select: { first_name: true, last_name: true } },
            },
          },
        },
      });
    return transfers.map(({ from_user, ...rest }) => ({
      ...rest,
      from_user: { id: from_user.id, ...profileName(from_user.profil) },
    }));
  }

  /** Transfert en attente destiné à l'utilisateur courant (404 / 403 / 409). */
  private async loadTransferForRecipient(
    tx: Prisma.TransactionClient,
    transferId: number,
    user: AuthUser,
  ) {
    const transfer = await tx.organization_ownership_transfer.findUnique({
      where: { id: transferId },
    });
    if (!transfer) throw new NotFoundException('Transfert introuvable');
    if (transfer.to_user_id !== user.userId) {
      throw new ForbiddenException('Ce transfert ne vous est pas destiné');
    }
    if (transfer.status !== ownership_transfer_status.pending) {
      throw new ConflictException('Transfert déjà traité');
    }
    return transfer;
  }

  /**
   * Acceptation atomique : le destinataire devient propriétaire, sa ligne gestionnaire
   * est supprimée et l'ancien propriétaire devient gestionnaire.
   */
  async acceptTransfer(transferId: number, user: AuthUser) {
    const result = await this.prismaService.$transaction(async (tx) => {
      const transfer = await this.loadTransferForRecipient(
        tx,
        transferId,
        user,
      );
      const orgId = transfer.organization_id;
      await tx.$queryRaw`SELECT id FROM organization WHERE id = ${orgId} FOR UPDATE`;

      const club = await tx.organization.findUniqueOrThrow({
        where: { id: orgId },
        select: { user_id: true },
      });
      const stillManager = await tx.organization_manager.count({
        where: { organization_id: orgId, user_id: user.userId },
      });
      if (club.user_id !== transfer.from_user_id || stillManager === 0) {
        // Situation changée depuis la demande (propriétaire ou gestionnaires modifiés)
        throw new ConflictException('Ce transfert n’est plus valable');
      }
      const { count } = await tx.organization_ownership_transfer.updateMany({
        where: { id: transferId, status: ownership_transfer_status.pending },
        data: {
          status: ownership_transfer_status.accepted,
          decided_at: new Date(),
        },
      });
      if (count === 0) throw new ConflictException('Transfert déjà traité');

      await tx.organization.update({
        where: { id: orgId },
        data: { user_id: user.userId },
      });
      await tx.organization_manager.deleteMany({
        where: { organization_id: orgId, user_id: user.userId },
      });
      await tx.organization_manager.upsert({
        where: {
          organization_id_user_id: {
            organization_id: orgId,
            user_id: transfer.from_user_id,
          },
        },
        create: { organization_id: orgId, user_id: transfer.from_user_id },
        update: {},
      });
      await organizationNotice(
        tx,
        orgId,
        [transfer.from_user_id],
        {
          kind: 'organization_transfer_answered',
          title: 'Transfert de propriété accepté',
          body: `Le transfert de propriété de « ${await organizationName(tx, orgId)} » a été accepté. Vous restez gestionnaire.`,
          link: `/club/${orgId}/gestion`,
          dedupeKey: `org-transfer-answer:${transferId}`,
        },
        user.userId,
      );
      return { organizationId: orgId, role: 'owner' as const };
    });
    void this.notifications.transferAnswered(transferId, true);
    return result;
  }

  async declineTransfer(transferId: number, user: AuthUser) {
    const result = await this.prismaService.$transaction(async (tx) => {
      const transfer = await this.loadTransferForRecipient(
        tx,
        transferId,
        user,
      );
      const { count } = await tx.organization_ownership_transfer.updateMany({
        where: { id: transferId, status: ownership_transfer_status.pending },
        data: {
          status: ownership_transfer_status.declined,
          decided_at: new Date(),
        },
      });
      if (count === 0) throw new ConflictException('Transfert déjà traité');
      await organizationNotice(
        tx,
        transfer.organization_id,
        [transfer.from_user_id],
        {
          kind: 'organization_transfer_answered',
          title: 'Transfert de propriété décliné',
          body: `Le transfert de propriété de « ${await organizationName(tx, transfer.organization_id)} » a été décliné.`,
          link: `/club/${transfer.organization_id}/gestion`,
          dedupeKey: `org-transfer-answer:${transferId}`,
        },
        user.userId,
      );
      return { id: transferId, declined: true };
    });
    void this.notifications.transferAnswered(transferId, false);
    return result;
  }
}
