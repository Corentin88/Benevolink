import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import {
  organization_status,
  ownership_transfer_status,
} from 'prisma/generated/prisma/enums';
import {
  ClubInvitationResponse,
  ClubMemberResponse,
  MyInvitationResponse,
  MyTransferResponse,
  OwnershipTransferResponse,
} from './interfaces/clubResponse';
import {
  AuthUser,
  ResourceAccessService,
} from 'src/auth/access/resource-access.service';
import { ClubNotificationService } from './club-notification.service';
import { organizationName, organizationNotice } from './organization-notice';

/** Durée de validité d'une invitation de gestionnaire. */
export const INVITATION_TTL_DAYS = 7;

/** Invitation encore utilisable (ni acceptée, ni refusée, ni révoquée, non expirée). */
const pendingInvitationWhere = (now: Date) =>
  ({
    accepted_at: null,
    declined_at: null,
    revoked_at: null,
    expires_at: { gt: now },
  }) satisfies Prisma.organization_invitationWhereInput;

const normalizeMail = (mail: string) => mail.trim().toLowerCase();

const profileName = (profil: { first_name: string; last_name: string }[]) => ({
  first_name: profil[0]?.first_name ?? null,
  last_name: profil[0]?.last_name ?? null,
});

/**
 * Équipe d'une association (lot 2a) : gestionnaires, invitations (création, révocation,
 * acceptation, refus) et transferts de propriété. Verrou de la ligne `organization` pour les
 * invitations et transferts concurrents ; notifications internes dans la transaction, e-mails
 * directs (ClubNotificationService) après validation.
 */
@Injectable()
export class ClubMembershipService {
  constructor(
    private prismaService: PrismaService,
    private resourceAccess: ResourceAccessService,
    private notifications: ClubNotificationService,
  ) {}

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
