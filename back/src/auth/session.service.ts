import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { user_role } from 'prisma/generated/prisma/enums';

/** État de la session renvoyé par `isActive` lorsqu'elle est valide. */
export interface ActiveSession {
  /** Adresse e-mail confirmée (relue en base à chaque requête). */
  emailVerified: boolean;
}

/** Contenu signé d'un jeton d'accès (voir AuthService._createUserTokens). */
export interface AccessTokenPayload {
  userId: number;
  role: user_role;
  /** Version des identifiants (voir `credentialVersion`) ; absente des jetons antérieurs : refusés. */
  sv?: string;
}

/**
 * Version des identifiants d'un compte : HMAC (clé dérivée du secret serveur) de l'empreinte
 * Argon2 du mot de passe. Toute écriture du mot de passe (modification, réinitialisation,
 * administration, anonymisation) produit une nouvelle empreinte, salée aléatoirement, donc une
 * nouvelle version : les jetons d'accès émis avant sont refusés immédiatement, sans migration.
 * Ni l'empreinte ni le mot de passe ne figurent dans le jeton (seul ce condensé tronqué, opaque).
 */
export function credentialVersion(passwordHash: string): string {
  const secret = process.env.SECRET_KEY;
  if (!secret) throw new Error('SECRET_KEY manquant');
  const key = createHmac('sha256', secret)
    .update('credential-version:v1')
    .digest();
  return createHmac('sha256', key)
    .update(passwordHash)
    .digest('base64url')
    .slice(0, 22);
}

/**
 * Révocation des jetons d'accès sans évolution du schéma.
 *
 * Un jeton JWT reste cryptographiquement valide jusqu'à son expiration ; on vérifie donc
 * à chaque requête authentifiée qu'il correspond toujours à l'état du compte :
 *  - compte supprimé                        → session invalide ;
 *  - rôle modifié depuis l'émission du jeton → session invalide (le client rafraîchit
 *    et obtient un jeton portant le nouveau rôle, relu en base par /auth/refresh-token) ;
 *  - déconnexion ou réinitialisation du mot de passe (refresh token effacé) → session invalide ;
 *  - mot de passe modifié depuis l'émission du jeton (`sv` ≠ version actuelle) → session invalide,
 *    même après une nouvelle connexion (un jeton dérobé ne redevient jamais valide).
 * La rotation du refresh token ne change pas `sv` : les requêtes concurrentes d'un même client
 * restent valides pendant un renouvellement.
 * La même requête fournit l'état de vérification de l'adresse e-mail (`req.user.emailVerified`).
 */
@Injectable()
export class SessionService {
  constructor(private readonly prismaService: PrismaService) {}

  async isActive(
    payload: Partial<AccessTokenPayload> | null | undefined,
  ): Promise<ActiveSession | null> {
    if (!payload || !Number.isInteger(payload.userId) || !payload.role)
      return null;

    const account = await this.prismaService.user.findUnique({
      where: { id: payload.userId },
      select: {
        role: true,
        password: true,
        refreshToken: true,
        email_verified_at: true,
        suspended_at: true,
        demo_key: true,
      },
    });

    if (
      !account ||
      account.demo_key ||
      account.role !== payload.role ||
      !account.refreshToken ||
      typeof payload.sv !== 'string' ||
      payload.sv !== credentialVersion(account.password) ||
      // Lot 7i : compte suspendu par l'administration → aucune session valide
      account.suspended_at
    )
      return null;
    return { emailVerified: !!account.email_verified_at };
  }
}
