import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { isDemoAddress } from 'src/public-demo/demo-address';
import { hashSecret } from '../password';
import { PrismaService } from 'prisma/prisma.service';
import type { Prisma } from 'prisma/generated/prisma/client';
import { user_token_type } from 'prisma/generated/prisma/enums';
import { MailService } from 'src/mail/mail.service';
import {
  emailChangeMail,
  emailChangeNoticeMail,
  emailVerificationMail,
  passwordChangedMail,
  passwordResetMail,
} from 'src/mail/templates';

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
/** Délai minimal entre deux jetons du même type pour un compte. */
export const TOKEN_COOLDOWN_MS = 60 * 1000;

export const INVALID_LINK_MESSAGE = 'Lien invalide ou expiré.';
export const FORGOT_PASSWORD_MESSAGE =
  "Si un compte existe pour cette adresse, un e-mail vient d'être envoyé.";

/** Routes du front qui reçoivent le jeton (`?token=`). */
export const VERIFY_EMAIL_PATH = '/verifier-email';
export const RESET_PASSWORD_PATH = '/reinitialiser-mot-de-passe';
export const CONFIRM_EMAIL_CHANGE_PATH = '/confirmer-email';

export const MAIL_TAKEN_MESSAGE =
  'Cette adresse e-mail est déjà utilisée par un autre compte.';

const tooManyRequests = () =>
  new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      error: 'Too Many Requests',
      message:
        'Un e-mail vient déjà d’être envoyé. Patientez une minute avant de réessayer.',
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );

/** Empreinte stockée en base : sha256 (hex) du jeton transmis par e-mail. */
export const hashToken = (token: string) =>
  createHash('sha256').update(token, 'utf8').digest('hex');

/**
 * Jetons à usage unique (vérification d'adresse, réinitialisation du mot de passe).
 *
 * - 32 octets aléatoires encodés en base64url dans le lien ; seule l'empreinte SHA-256 est stockée.
 * - Consommation atomique (`updateMany` conditionnel) : un jeton ne sert qu'une fois, même
 *   en cas de requêtes simultanées.
 * - Aucun jeton, lien ou empreinte n'est jamais journalisé.
 */
@Injectable()
export class AccountSecurityService {
  private readonly logger = new Logger(AccountSecurityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  // ───────────────────────────── Jetons ─────────────────────────────

  private async createToken(
    tx: Prisma.TransactionClient,
    userId: number,
    type: user_token_type,
    newMail?: string,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const ttl =
      type === user_token_type.password_reset
        ? PASSWORD_RESET_TTL_MS
        : EMAIL_VERIFICATION_TTL_MS;
    await tx.user_token.create({
      data: {
        user_id: userId,
        type,
        token_hash: hashToken(token),
        expires_at: new Date(Date.now() + ttl),
        ...(newMail ? { new_mail: newMail } : {}),
      },
    });
    return token;
  }

  /** Invalide les jetons non utilisés d'un type pour un compte. */
  private invalidateTokens(
    tx: Prisma.TransactionClient,
    userId: number,
    type: user_token_type,
  ) {
    return tx.user_token.updateMany({
      where: { user_id: userId, type, used_at: null },
      data: { used_at: new Date() },
    });
  }

  /**
   * Consomme un jeton valide du type attendu (non utilisé, non expiré) ; renvoie l'id du
   * compte, ou null. Atomique : une seule consommation réussit.
   */
  private async consumeToken(
    tx: Prisma.TransactionClient,
    rawToken: string,
    type: user_token_type,
  ): Promise<number | null> {
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const token = await tx.user_token.findUnique({
      where: { token_hash: tokenHash },
      select: { id: true, user_id: true },
    });
    if (!token) return null;
    const { count } = await tx.user_token.updateMany({
      where: {
        id: token.id,
        type,
        used_at: null,
        expires_at: { gt: now },
        user: { demo_key: null },
      },
      data: { used_at: now },
    });
    return count === 1 ? token.user_id : null;
  }

  /** Verrou sur la ligne du compte : sérialise les demandes concurrentes d'un même compte. */
  private lockUser(tx: Prisma.TransactionClient, userId: number) {
    return tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
  }

  private async firstName(userId: number): Promise<string | null> {
    const profil = await this.prisma.profil.findFirst({
      where: { user_id: userId },
      select: { first_name: true },
    });
    return profil?.first_name ?? null;
  }

  /** Envoi non bloquant (après la persistance du jeton) ; ne lève jamais. */
  private sendVerificationMail(userId: number, to: string, token: string) {
    const url = this.mail.appLink(VERIFY_EMAIL_PATH, { token });
    void this.firstName(userId)
      .catch(() => null)
      .then((firstName) =>
        this.mail.send(to, emailVerificationMail({ firstName, url })),
      )
      .catch(() => undefined);
  }

  // ───────────────────────────── Vérification de l'adresse ─────────────────────────────

  /**
   * Émet un jeton de vérification et envoie l'e-mail (inscription, changement d'adresse par
   * un admin). Sans cooldown ; invalide les jetons de vérification précédents.
   * Ne lève jamais : un échec est journalisé sans donnée sensible.
   */
  async issueEmailVerification(userId: number): Promise<void> {
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { mail: true, email_verified_at: true, demo_key: true },
        });
        if (!user || user.demo_key || user.email_verified_at) return null;
        await this.invalidateTokens(
          tx,
          userId,
          user_token_type.email_verification,
        );
        const token = await this.createToken(
          tx,
          userId,
          user_token_type.email_verification,
        );
        return { mail: user.mail, token };
      });
      if (!result) return;
      this.sendVerificationMail(userId, result.mail, result.token);
    } catch {
      this.logger.warn(
        `Jeton de vérification non émis pour le compte #${userId}`,
      );
    }
  }

  /**
   * Renvoi à la demande de l'utilisateur connecté.
   * 409 EMAIL_ALREADY_VERIFIED ; 429 si un jeton a été émis il y a moins de 60 s.
   */
  async resendEmailVerification(userId: number): Promise<{ sent: true }> {
    const { mail, token } = await this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { mail: true, email_verified_at: true, demo_key: true },
      });
      if (!user || user.demo_key)
        throw new NotFoundException('Utilisateur introuvable');
      if (user.email_verified_at) {
        throw new ConflictException({
          statusCode: HttpStatus.CONFLICT,
          error: 'Conflict',
          message: 'Votre adresse e-mail est déjà vérifiée.',
          code: 'EMAIL_ALREADY_VERIFIED',
        });
      }
      const recent = await tx.user_token.count({
        where: {
          user_id: userId,
          type: user_token_type.email_verification,
          created_at: { gt: new Date(Date.now() - TOKEN_COOLDOWN_MS) },
        },
      });
      if (recent > 0) throw tooManyRequests();
      await this.invalidateTokens(
        tx,
        userId,
        user_token_type.email_verification,
      );
      return {
        mail: user.mail,
        token: await this.createToken(
          tx,
          userId,
          user_token_type.email_verification,
        ),
      };
    });
    this.sendVerificationMail(userId, mail, token);
    return { sent: true };
  }

  /** Confirme l'adresse ; 400 générique si le jeton est inexistant, expiré, utilisé ou d'un autre type. */
  async verifyEmail(rawToken: string): Promise<{ verified: true }> {
    const verified = await this.prisma.$transaction(async (tx) => {
      const userId = await this.consumeToken(
        tx,
        rawToken,
        user_token_type.email_verification,
      );
      if (userId === null) return false;
      // Idempotent : un compte déjà vérifié conserve sa date de vérification
      await tx.user.updateMany({
        where: { id: userId, email_verified_at: null },
        data: { email_verified_at: new Date() },
      });
      await this.invalidateTokens(
        tx,
        userId,
        user_token_type.email_verification,
      );
      return true;
    });
    if (!verified) throw new BadRequestException(INVALID_LINK_MESSAGE);
    return { verified: true };
  }

  // ───────────────────────────── Mot de passe oublié ─────────────────────────────

  /**
   * Demande de réinitialisation. Silencieuse : aucun résultat observable (compte inexistant,
   * cooldown de 60 s, échec d'envoi). L'appelant ne l'attend pas. Ne lève jamais.
   */
  async requestPasswordReset(rawMail: string): Promise<void> {
    try {
      const mail = rawMail.trim();
      if (isDemoAddress(mail)) return;
      const user = await this.prisma.user.findUnique({
        where: { mail },
        select: { id: true, mail: true, demo_key: true },
      });
      if (!user || user.demo_key) return;
      const token = await this.prisma.$transaction(async (tx) => {
        await this.lockUser(tx, user.id);
        const recent = await tx.user_token.count({
          where: {
            user_id: user.id,
            type: user_token_type.password_reset,
            created_at: { gt: new Date(Date.now() - TOKEN_COOLDOWN_MS) },
          },
        });
        if (recent > 0) return null;
        await this.invalidateTokens(
          tx,
          user.id,
          user_token_type.password_reset,
        );
        return this.createToken(tx, user.id, user_token_type.password_reset);
      });
      if (!token) return;
      const url = this.mail.appLink(RESET_PASSWORD_PATH, { token });
      const firstName = await this.firstName(user.id);
      void this.mail
        .send(user.mail, passwordResetMail({ firstName, url }))
        .catch(() => undefined);
    } catch {
      this.logger.warn('Demande de réinitialisation non traitée');
    }
  }

  /**
   * Nouveau mot de passe : jeton consommé, mot de passe haché (argon2), toutes les sessions
   * révoquées (refreshToken = null) et autres jetons de réinitialisation invalidés.
   * Le lien ayant été reçu à l'adresse du compte, celle-ci est aussi considérée vérifiée
   * (date de vérification existante conservée ; liens de vérification en attente caducs).
   * Les jetons de réinitialisation sont invalidés à chaque changement d'adresse : un lien
   * envoyé à une ancienne adresse ne peut donc jamais valider la nouvelle.
   */
  async resetPassword(
    rawToken: string,
    password: string,
  ): Promise<{ reset: true }> {
    // Pré-contrôle peu coûteux : un jeton inexistant, utilisé ou expiré ne déclenche
    // aucun hachage argon2 (la consommation atomique reste faite dans la transaction).
    const candidate = await this.prisma.user_token.findFirst({
      where: {
        token_hash: hashToken(rawToken),
        type: user_token_type.password_reset,
        used_at: null,
        expires_at: { gt: new Date() },
        user: { demo_key: null },
      },
      select: { id: true },
    });
    if (!candidate) throw new BadRequestException(INVALID_LINK_MESSAGE);
    // Hachage hors transaction (coûteux)
    const hashed = await hashSecret(password);
    const reset = await this.prisma.$transaction(async (tx) => {
      const userId = await this.consumeToken(
        tx,
        rawToken,
        user_token_type.password_reset,
      );
      if (userId === null) return false;
      await tx.user.update({
        where: { id: userId },
        data: { password: hashed, refreshToken: null },
        select: { id: true },
      });
      await tx.user.updateMany({
        where: { id: userId, email_verified_at: null },
        data: { email_verified_at: new Date() },
      });
      await this.invalidateTokens(tx, userId, user_token_type.password_reset);
      await this.invalidateTokens(
        tx,
        userId,
        user_token_type.email_verification,
      );
      return true;
    });
    if (!reset) throw new BadRequestException(INVALID_LINK_MESSAGE);
    return { reset: true };
  }

  // ───────────────────────────── Changement d'adresse ─────────────────────────────

  /** Changement d'adresse en attente de confirmation (le plus récent valide), ou null. */
  async getPendingEmailChange(
    userId: number,
  ): Promise<{ mail: string; expiresAt: Date } | null> {
    const token = await this.prisma.user_token.findFirst({
      where: {
        user_id: userId,
        type: user_token_type.email_change,
        used_at: null,
        expires_at: { gt: new Date() },
      },
      orderBy: { created_at: 'desc' },
      select: { new_mail: true, expires_at: true },
    });
    return token?.new_mail
      ? { mail: token.new_mail, expiresAt: token.expires_at }
      : null;
  }

  /**
   * Demande de changement d'adresse (BL-IDENT-05) : l'adresse actuelle reste active ; un lien
   * est envoyé à la nouvelle adresse, un avertissement à l'ancienne. Le mot de passe actuel est
   * exigé par l'appelant. 409 si l'adresse est prise, 400 si identique, 429 sous 60 s.
   */
  async requestEmailChange(
    userId: number,
    rawMail: string,
  ): Promise<{ pendingMail: string }> {
    const newMail = rawMail.trim();
    if (isDemoAddress(newMail))
      throw new BadRequestException('Cette adresse e-mail est réservée.');
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, userId);
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { mail: true, demo_key: true },
      });
      if (!user || user.demo_key)
        throw new NotFoundException('Utilisateur introuvable');
      if (user.mail.toLowerCase() === newMail.toLowerCase()) {
        throw new BadRequestException(
          'La nouvelle adresse est identique à l’adresse actuelle.',
        );
      }
      if (await tx.user.count({ where: { mail: newMail } })) {
        throw new ConflictException(MAIL_TAKEN_MESSAGE);
      }
      const recent = await tx.user_token.count({
        where: {
          user_id: userId,
          type: user_token_type.email_change,
          created_at: { gt: new Date(Date.now() - TOKEN_COOLDOWN_MS) },
        },
      });
      if (recent > 0) throw tooManyRequests();
      await this.invalidateTokens(tx, userId, user_token_type.email_change);
      const token = await this.createToken(
        tx,
        userId,
        user_token_type.email_change,
        newMail,
      );
      return { oldMail: user.mail, token };
    });

    const url = this.mail.appLink(CONFIRM_EMAIL_CHANGE_PATH, {
      token: result.token,
    });
    void this.firstName(userId)
      .catch(() => null)
      .then(async (firstName) => {
        await this.mail.send(newMail, emailChangeMail({ firstName, url }));
        await this.mail.send(
          result.oldMail,
          emailChangeNoticeMail({ firstName }),
        );
      })
      .catch(() => undefined);
    return { pendingMail: newMail };
  }

  /** Annule le changement d'adresse en attente (idempotent). */
  async cancelEmailChange(userId: number): Promise<{ cancelled: true }> {
    await this.prisma.$transaction((tx) =>
      this.invalidateTokens(tx, userId, user_token_type.email_change),
    );
    return { cancelled: true };
  }

  /**
   * Confirme le changement d'adresse via le lien reçu à la nouvelle adresse : l'adresse est
   * appliquée et considérée vérifiée ; tous les autres liens en attente deviennent caducs.
   * 400 générique si le jeton est invalide ; 409 si l'adresse a été prise entre-temps.
   */
  async confirmEmailChange(rawToken: string): Promise<{ mail: string }> {
    const tokenHash = hashToken(rawToken);
    const pending = await this.prisma.user_token.findUnique({
      where: { token_hash: tokenHash },
      select: { type: true, new_mail: true },
    });
    if (
      pending?.type !== user_token_type.email_change ||
      !pending.new_mail ||
      isDemoAddress(pending.new_mail)
    ) {
      throw new BadRequestException(INVALID_LINK_MESSAGE);
    }
    const newMail = pending.new_mail;
    const applied = await this.prisma
      .$transaction(async (tx) => {
        const userId = await this.consumeToken(
          tx,
          rawToken,
          user_token_type.email_change,
        );
        if (userId === null) return false;
        await tx.user.update({
          where: { id: userId },
          data: { mail: newMail, email_verified_at: new Date() },
          select: { id: true },
        });
        await this.invalidateMailTokens(tx, userId);
        return true;
      })
      .catch((error: unknown) => {
        // Contrainte d'unicité : adresse prise par un autre compte depuis la demande
        if ((error as { code?: string }).code === 'P2002') {
          throw new ConflictException(MAIL_TAKEN_MESSAGE);
        }
        throw error;
      });
    if (!applied) throw new BadRequestException(INVALID_LINK_MESSAGE);
    return { mail: newMail };
  }

  /** Avertit le titulaire du compte d'un changement de mot de passe (non bloquant). */
  notifyPasswordChanged(userId: number, to: string) {
    void this.firstName(userId)
      .catch(() => null)
      .then((firstName) =>
        this.mail.send(to, passwordChangedMail({ firstName })),
      )
      .catch(() => undefined);
  }

  /**
   * À appeler dans la transaction qui change l'adresse : tous les liens envoyés à l'ancienne
   * adresse (vérification et réinitialisation) deviennent caducs.
   */
  invalidateMailTokens(tx: Prisma.TransactionClient, userId: number) {
    return tx.user_token.updateMany({
      where: { user_id: userId, used_at: null },
      data: { used_at: new Date() },
    });
  }
}
