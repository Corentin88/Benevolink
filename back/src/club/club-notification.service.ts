import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { MailService } from 'src/mail/mail.service';
import {
  invitationAnsweredMail,
  managerInvitationMail,
  organizationSuspendedMail,
  organizationUnsuspendedMail,
  transferAnsweredMail,
  transferRequestedMail,
  type MailTemplateType,
} from 'src/mail/templates';

const NAME_SELECT = {
  profil: { select: { first_name: true, last_name: true }, take: 1 },
} as const;

const firstProfil = (user: {
  profil: { first_name: string; last_name: string }[];
}) => user.profil[0] ?? null;

/** Pages du front ciblées par les liens. */
export const INVITATIONS_PATH = '/invitations';
export const SIGNUP_PATH = '/choose-signup';

/**
 * E-mails liés au cycle de vie des associations (BL-NOTIF-01).
 *
 * Chaque méthode est appelée APRÈS la persistance de l'état métier (invitation, transfert,
 * statut) et n'est jamais attendue : `void this.notifications.x(...)`. Les données sont relues
 * en base, puis l'e-mail est envoyé ; aucune erreur n'est propagée (journal sans donnée sensible).
 */
@Injectable()
export class ClubNotificationService {
  private readonly logger = new Logger(ClubNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  private async run(
    type: MailTemplateType,
    task: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await task();
    } catch {
      this.logger.warn(`Notification « ${type} » non envoyée`);
    }
  }

  /** Invitation d'un gestionnaire : e-mail à l'adresse invitée. */
  invitationCreated(invitationId: number): Promise<void> {
    return this.run('manager_invitation', async () => {
      const invitation =
        await this.prisma.organization_invitation.findUniqueOrThrow({
          where: { id: invitationId },
          select: {
            mail: true,
            organization: { select: { name: true } },
            invited_by: { select: NAME_SELECT },
          },
        });
      const hasAccount =
        (await this.prisma.user.count({ where: { mail: invitation.mail } })) >
        0;
      await this.mail.send(
        invitation.mail,
        managerInvitationMail({
          organizationName: invitation.organization.name,
          inviter: firstProfil(invitation.invited_by),
          hasAccount,
          invitationsUrl: this.mail.appLink(INVITATIONS_PATH),
          signupUrl: this.mail.appLink(SIGNUP_PATH),
        }),
      );
    });
  }

  /** Réponse à une invitation : e-mail au propriétaire actuel de l'association. */
  invitationAnswered(
    invitationId: number,
    accepted: boolean,
    memberId: number,
  ): Promise<void> {
    return this.run(
      accepted ? 'invitation_accepted' : 'invitation_declined',
      async () => {
        const invitation =
          await this.prisma.organization_invitation.findUniqueOrThrow({
            where: { id: invitationId },
            select: {
              mail: true,
              organization: {
                select: { name: true, user: { select: { mail: true } } },
              },
            },
          });
        const member = await this.prisma.user.findUnique({
          where: { id: memberId },
          select: NAME_SELECT,
        });
        await this.mail.send(
          invitation.organization.user.mail,
          invitationAnsweredMail({
            accepted,
            organizationName: invitation.organization.name,
            member: member ? firstProfil(member) : null,
            mail: invitation.mail,
          }),
        );
      },
    );
  }

  /** Demande de transfert : e-mail au destinataire. */
  transferRequested(transferId: number): Promise<void> {
    return this.run('transfer_requested', async () => {
      const transfer =
        await this.prisma.organization_ownership_transfer.findUniqueOrThrow({
          where: { id: transferId },
          select: {
            organization: { select: { name: true } },
            from_user: { select: NAME_SELECT },
            to_user: { select: { mail: true } },
          },
        });
      await this.mail.send(
        transfer.to_user.mail,
        transferRequestedMail({
          organizationName: transfer.organization.name,
          from: firstProfil(transfer.from_user),
          invitationsUrl: this.mail.appLink(INVITATIONS_PATH),
        }),
      );
    });
  }

  /** Réponse à un transfert : e-mail à l'ancien propriétaire (auteur de la demande). */
  transferAnswered(transferId: number, accepted: boolean): Promise<void> {
    return this.run(
      accepted ? 'transfer_accepted' : 'transfer_declined',
      async () => {
        const transfer =
          await this.prisma.organization_ownership_transfer.findUniqueOrThrow({
            where: { id: transferId },
            select: {
              organization: { select: { name: true } },
              from_user: { select: { mail: true } },
              to_user: { select: NAME_SELECT },
            },
          });
        await this.mail.send(
          transfer.from_user.mail,
          transferAnsweredMail({
            accepted,
            organizationName: transfer.organization.name,
            to: firstProfil(transfer.to_user),
          }),
        );
      },
    );
  }

  /** Suspension / levée de suspension : e-mail au propriétaire. */
  suspensionChanged(organizationId: number, suspended: boolean): Promise<void> {
    return this.run(
      suspended ? 'organization_suspended' : 'organization_unsuspended',
      async () => {
        const organization = await this.prisma.organization.findUniqueOrThrow({
          where: { id: organizationId },
          select: {
            name: true,
            suspension_reason: true,
            user: { select: { mail: true } },
          },
        });
        await this.mail.send(
          organization.user.mail,
          suspended
            ? organizationSuspendedMail({
                organizationName: organization.name,
                reason: organization.suspension_reason ?? '',
              })
            : organizationUnsuspendedMail({
                organizationName: organization.name,
              }),
        );
      },
    );
  }
}
