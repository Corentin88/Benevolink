import { anonymizeDiscovery } from 'src/discovery/discovery-anonymize';
import { anonymizeReviews } from 'src/review/review-anonymize';
import { anonymizeChatRoles } from 'src/chat/chat-anonymize';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import { ImageAssetService } from 'src/image-asset/image-asset.service';
import {
  organization_status,
  ownership_transfer_status,
  user_role,
} from 'prisma/generated/prisma/enums';
import { MailService } from 'src/mail/mail.service';
import { accountDeletedMail } from 'src/mail/templates';

/** Domaine réservé (.invalid, RFC 2606) : l'adresse anonymisée ne peut jamais recevoir d'e-mail. */
export const deletedMailOf = (userId: number) =>
  `supprime-${userId}@comptes-supprimes.benevolink.invalid`;
export const DELETED_FIRST_NAME = 'Compte';
export const DELETED_LAST_NAME = 'supprimé';

export interface OwnedOrganizationState {
  id: number;
  name: string;
  status: organization_status;
  /** Transfert de propriété en attente de réponse du destinataire */
  pendingTransfer: boolean;
  /** Événements publiés à venir : empêchent l'archivage (BL-ASSO-05) */
  upcomingPublishedEvents: number;
  /** Doit être transférée ou archivée avant la suppression du compte */
  requiresResolution: boolean;
}

export interface DeletionPreview {
  /** Compte administrateur : suppression impossible tant que le rôle admin est attribué */
  isAdmin: boolean;
  ownedOrganizations: OwnedOrganizationState[];
  managedOrganizations: { id: number; name: string }[];
  upcomingAssignments: number;
  pendingApplications: number;
  pastMissions: number;
}

export interface DeletionOptions {
  /** Archiver les associations actives possédées (alternative explicite au transfert) */
  archiveOwnedOrganizations?: boolean;
}

/**
 * Suppression de compte encadrée (BL-IDENT-04) — anonymisation, jamais de suppression physique
 * de la ligne `user` (missions passées, évaluations et associations archivées y restent rattachées).
 *
 * - Administrateur : refusé (403 ADMIN_ACCOUNT_PROTECTED) ; le rôle doit d'abord être retiré
 *   par un autre administrateur.
 * - Associations possédées actives : transfert accepté ou archivage explicite exigé
 *   (409 OWNED_ORGANIZATIONS). Archivage impossible si des événements publiés sont à venir
 *   (409 ORGANIZATION_HAS_UPCOMING_EVENTS) : transfert, ou attente de leur fin. Une association
 *   archivée ou suspendue ne bloque pas.
 * - Effacé : profil (nom remplacé, coordonnées, description, photo, adresse), compétences,
 *   domaines, jetons, rôle de gestionnaire, candidatures et affectations à venir ;
 *   invitations et transferts en attente annulés.
 * - Conservé, anonymisé : missions passées, suivis, évaluations reçues, associations
 *   archivées/suspendues. Preuve de traitement : `deleted_at` sur la ligne anonymisée.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  private async ownedOrganizations(
    tx: Prisma.TransactionClient | PrismaService,
    userId: number,
    now: Date,
  ): Promise<OwnedOrganizationState[]> {
    const owned = await tx.organization.findMany({
      where: { user_id: userId },
      select: {
        id: true,
        name: true,
        status: true,
        organization_ownership_transfer: {
          where: { status: ownership_transfer_status.pending },
          select: { id: true },
        },
        _count: {
          select: {
            event: {
              where: {
                status: { in: ['published', 'in_progress'] },
                OR: [{ start: { gte: now } }, { end: { gte: now } }],
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    return owned.map((o) => ({
      id: o.id,
      name: o.name,
      status: o.status,
      pendingTransfer: o.organization_ownership_transfer.length > 0,
      upcomingPublishedEvents: o._count.event,
      requiresResolution: o.status === organization_status.active,
    }));
  }

  private activeTaskWhere(userId: number, now: Date) {
    return { user_id: userId, task: { end: { gte: now } } };
  }

  async preview(userId: number): Promise<DeletionPreview> {
    const now = new Date();
    const account = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, deleted_at: true },
    });
    if (!account || account.deleted_at)
      throw new NotFoundException('Utilisateur introuvable');
    const [owned, managed, upcomingAssignments, pendingApplications, past] =
      await Promise.all([
        this.ownedOrganizations(this.prisma, userId, now),
        this.prisma.organization_manager.findMany({
          where: { user_id: userId },
          select: { organization: { select: { id: true, name: true } } },
        }),
        this.prisma.task_assign.count({
          where: {
            ...this.activeTaskWhere(userId, now),
            status: { not: 'cancelled' as const },
          },
        }),
        this.prisma.user_apply_task.count({
          where: this.activeTaskWhere(userId, now),
        }),
        this.prisma.task_assign.count({
          where: {
            user_id: userId,
            status: { not: 'cancelled' as const },
            task: { end: { lt: now } },
          },
        }),
      ]);
    return {
      isAdmin: account.role === user_role.admin,
      ownedOrganizations: owned,
      managedOrganizations: managed.map((m) => m.organization),
      upcomingAssignments,
      pendingApplications,
      pastMissions: past,
    };
  }

  /** Anonymise le compte. L'appelant vérifie l'identité (mot de passe) ou le rôle admin. */
  async deleteAccount(
    userId: number,
    options: DeletionOptions = {},
  ): Promise<{ deleted: true; archivedOrganizations: number[] }> {
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
      const account = await tx.user.findUnique({
        where: { id: userId },
        select: {
          mail: true,
          role: true,
          deleted_at: true,
          profil: { select: { first_name: true, address_id: true } },
        },
      });
      if (!account || account.deleted_at)
        throw new NotFoundException('Utilisateur introuvable');
      if (account.role === user_role.admin) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          message:
            'Un compte administrateur ne peut pas être supprimé. Le rôle administrateur doit d’abord être retiré par un autre administrateur.',
          code: 'ADMIN_ACCOUNT_PROTECTED',
        });
      }

      // ── Associations possédées : résolution explicite ──
      const owned = (await this.ownedOrganizations(tx, userId, now)).filter(
        (o) => o.requiresResolution,
      );
      if (owned.length && !options.archiveOwnedOrganizations) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message:
            'Vous êtes propriétaire d’associations actives : transférez-en la propriété ou archivez-les avant de supprimer votre compte.',
          code: 'OWNED_ORGANIZATIONS',
          organizations: owned,
        });
      }
      const blocked = owned.filter((o) => o.upcomingPublishedEvents > 0);
      if (blocked.length) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message:
            'Des événements publiés sont à venir dans vos associations : elles ne peuvent pas être archivées. Transférez-en la propriété ou attendez la fin de ces événements.',
          code: 'ORGANIZATION_HAS_UPCOMING_EVENTS',
          organizations: blocked,
        });
      }
      const ownedIds = owned.map((o) => o.id);
      if (ownedIds.length) {
        await tx.organization.updateMany({
          where: { id: { in: ownedIds }, status: organization_status.active },
          data: { status: organization_status.archived, archived_at: now },
        });
      }

      // ── Liens associatifs en attente ──
      await tx.organization_ownership_transfer.updateMany({
        where: {
          status: ownership_transfer_status.pending,
          OR: [{ from_user_id: userId }, { to_user_id: userId }],
        },
        data: { status: ownership_transfer_status.cancelled, decided_at: now },
      });
      await tx.organization_invitation.updateMany({
        where: {
          accepted_at: null,
          declined_at: null,
          revoked_at: null,
          OR: [{ invited_by_id: userId }, { mail: account.mail }],
        },
        data: { revoked_at: now },
      });
      await tx.organization_manager.deleteMany({ where: { user_id: userId } });

      // ── Missions : seules les candidatures et affectations à venir sont retirées ──
      await tx.user_apply_task.deleteMany({
        where: this.activeTaskWhere(userId, now),
      });
      await tx.task_assign.deleteMany({
        where: this.activeTaskWhere(userId, now),
      });

      // ── Désistements et demandes sur pointage : justificatifs effacés, textes libres retirés (décisions conservées) ──
      await tx.withdrawal_attachment.updateMany({
        where: {
          purged_at: null,
          OR: [
            { withdrawal: { user_id: userId } },
            { claim: { user_id: userId } },
          ],
        },
        data: { data: null, purged_at: now },
      });
      await tx.attendance_claim.updateMany({
        where: { user_id: userId, message: { not: null } },
        data: { message: null },
      });
      await tx.assignment_withdrawal.updateMany({
        where: { user_id: userId, reason: { not: null } },
        data: { reason: null },
      });

      // ── Données personnelles ──
      const ownSkills = await tx.user_skill.findMany({
        where: { user_id: userId },
        select: { skill_name: true },
      });
      await tx.user_skill.deleteMany({ where: { user_id: userId } });
      // Minimisation : une compétence proposée (non validée) que plus personne n'utilise disparaît
      await tx.skill.deleteMany({
        where: {
          name: { in: ownSkills.map((s) => s.skill_name) },
          status: { not: 'approved' },
          user_skill: { none: {} },
          skill_has_category: { none: {} },
          task_skill: { none: {} },
          taskpreset_skill: { none: {} },
        },
      });
      await tx.user_domain.deleteMany({ where: { user_id: userId } });
      // Avatar téléversé hors service (fichiers repris par le balayage des orphelins)
      await ImageAssetService.anonymize(tx, userId);
      await tx.user_token.deleteMany({ where: { user_id: userId } });
      const addressIds = account.profil
        .map((p) => p.address_id)
        .filter((id): id is number => id !== null);
      await tx.profil.updateMany({
        where: { user_id: userId },
        data: {
          first_name: DELETED_FIRST_NAME,
          last_name: DELETED_LAST_NAME,
          description: null,
          profil_picture: null,
          phone_number: null,
          address_id: null,
        },
      });
      for (const addressId of addressIds) {
        // Adresse personnelle supprimée sauf si (anormalement) partagée avec une autre ressource
        const [profiles, organizations, events] = await Promise.all([
          tx.profil.count({ where: { address_id: addressId } }),
          tx.organization.count({ where: { address_id: addressId } }),
          tx.event.count({ where: { address_id: addressId } }),
        ]);
        if (!profiles && !organizations && !events) {
          await tx.address.delete({ where: { id: addressId } });
        }
      }
      // Notifications internes : propres au compte, sans valeur d'historique
      await tx.notification.deleteMany({ where: { user_id: userId } });
      await tx.notification_preference.deleteMany({
        where: { user_id: userId },
      });
      // Karma personnel (lot 6a) : jamais public, sans valeur après anonymisation ; registre du
      // compte supprimé en cascade. Le karma des associations n'est pas concerné.
      await tx.karma_account.deleteMany({ where: { user_id: userId } });
      // Badges personnels (lot 6b) : faits et attributions supprimés (journal en cascade) ; les
      // badges des associations, y compris « bénévoles distincts », ne sont pas concernés.
      await tx.badge_award.deleteMany({
        where: { owner_type: 'volunteer', owner_id: userId },
      });
      await tx.achievement_fact.deleteMany({
        where: { owner_type: 'volunteer', owner_id: userId },
      });
      // Évaluations (lot 6c) : reçues supprimées, données sur les associations sans auteur
      await anonymizeReviews(tx, userId);
      // Chat (lot 7a) : désignations closes, principal désigné effacé
      await anonymizeChatRoles(tx, userId);
      // Découverte (lot 8) : favoris, suivis, lieux, recherches, historique, préférences
      await anonymizeDiscovery(tx, userId);
      await tx.user.update({
        where: { id: userId },
        data: {
          mail: deletedMailOf(userId),
          // Valeur non hachée : aucune connexion possible
          password: '!',
          refreshToken: null,
          email_verified_at: null,
          role: user_role.volunteer,
          deleted_at: now,
        },
        select: { id: true },
      });
      return {
        mail: account.mail,
        firstName: account.profil[0]?.first_name ?? null,
        archived: ownedIds,
      };
    });

    void this.mail
      .send(result.mail, accountDeletedMail({ firstName: result.firstName }))
      .catch(() => undefined);
    this.logger.log(`Compte #${userId} anonymisé`);
    return { deleted: true, archivedOrganizations: result.archived };
  }
}
