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
}

/**
 * Révocation des jetons d'accès sans évolution du schéma.
 *
 * Un jeton JWT reste cryptographiquement valide jusqu'à son expiration ; on vérifie donc
 * à chaque requête authentifiée qu'il correspond toujours à l'état du compte :
 *  - compte supprimé                        → session invalide ;
 *  - rôle modifié depuis l'émission du jeton → session invalide (le client rafraîchit
 *    et obtient un jeton portant le nouveau rôle, relu en base par /auth/refresh-token) ;
 *  - déconnexion ou réinitialisation du mot de passe (refresh token effacé) → session invalide.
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
        refreshToken: true,
        email_verified_at: true,
        suspended_at: true,
      },
    });

    if (
      !account ||
      account.role !== payload.role ||
      !account.refreshToken ||
      // Lot 7i : compte suspendu par l'administration → aucune session valide
      account.suspended_at
    )
      return null;
    return { emailVerified: !!account.email_verified_at };
  }
}
