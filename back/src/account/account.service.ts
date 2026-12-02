import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { AuthService } from 'src/auth/auth.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';
import { ResourceAccessService } from 'src/auth/access/resource-access.service';
import {
  AccountDeletionService,
  type DeletionOptions,
} from './account-deletion.service';
import type { user_role } from 'prisma/generated/prisma/enums';

export const WRONG_PASSWORD_MESSAGE = 'Mot de passe actuel incorrect.';

export interface AccountOverview {
  id: number;
  mail: string;
  role: user_role;
  emailVerified: boolean;
  /** Propriétaire ou gestionnaire d'au moins une association (affichage de l'espace organisateur). */
  isOrganizer: boolean;
  /** Lot 7f : co-organisateur ou principal délégué d'au moins un événement (espace organisateur). */
  hasEventDelegation: boolean;
  /** Nouvelle adresse en attente de confirmation. */
  pendingMail: string | null;
  createdAt: Date;
}

/** Paramètres du compte de l'utilisateur connecté (jamais d'un autre compte). */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly accountSecurity: AccountSecurityService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly deletion: AccountDeletionService,
  ) {}

  private async findAccount(userId: number) {
    const account = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        mail: true,
        role: true,
        password: true,
        email_verified_at: true,
        created_at: true,
      },
    });
    if (!account) throw new NotFoundException('Utilisateur introuvable');
    return account;
  }

  /** Vérifie le mot de passe actuel (400 générique s'il est faux). */
  private async assertPassword(hash: string, password: string) {
    if (!(await this.authService.compare(hash, password))) {
      throw new BadRequestException(WRONG_PASSWORD_MESSAGE);
    }
  }

  async overview(userId: number): Promise<AccountOverview> {
    const account = await this.findAccount(userId);
    const [isOrganizer, hasEventDelegation, pending] = await Promise.all([
      this.resourceAccess.isOrganizer(userId),
      this.resourceAccess.hasEventDelegation(userId),
      this.accountSecurity.getPendingEmailChange(userId),
    ]);
    return {
      id: account.id,
      mail: account.mail,
      role: account.role,
      emailVerified: !!account.email_verified_at,
      isOrganizer,
      hasEventDelegation,
      pendingMail: pending?.mail ?? null,
      createdAt: account.created_at,
    };
  }

  /**
   * Changement de mot de passe : mot de passe actuel exigé, nouveau mot de passe haché, puis
   * nouvelle session émise pour l'appareil courant. Le refresh token étant unique par compte,
   * toutes les autres sessions sont révoquées.
   */
  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ) {
    const account = await this.findAccount(userId);
    await this.assertPassword(account.password, currentPassword);
    if (await this.authService.compare(account.password, newPassword)) {
      throw new BadRequestException(
        'Le nouveau mot de passe doit être différent de l’actuel.',
      );
    }
    const password = await this.authService.hash(newPassword);
    await this.prisma.user.update({
      where: { id: userId },
      data: { password, refreshToken: null },
      select: { id: true },
    });
    // Nouvelle version des identifiants : jetons d'accès des autres appareils refusés aussitôt
    const tokens = await this.authService._createUserTokens(
      { userId, role: account.role },
      password,
    );
    this.accountSecurity.notifyPasswordChanged(userId, account.mail);
    return tokens;
  }

  async requestEmailChange(userId: number, mail: string, password: string) {
    const account = await this.findAccount(userId);
    await this.assertPassword(account.password, password);
    return this.accountSecurity.requestEmailChange(userId, mail);
  }

  /** Suppression de son propre compte : mot de passe actuel exigé (confirmation d'identité). */
  async deleteOwnAccount(
    userId: number,
    password: string,
    options: DeletionOptions,
  ) {
    const account = await this.findAccount(userId);
    await this.assertPassword(account.password, password);
    return this.deletion.deleteAccount(userId, options);
  }

  deletionPreview(userId: number) {
    return this.deletion.preview(userId);
  }
}
