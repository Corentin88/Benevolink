import { Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { user_role } from 'prisma/generated/prisma/enums';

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
 */
@Injectable()
export class SessionService {
  constructor(private readonly prismaService: PrismaService) {}

  async isActive(
    payload: Partial<AccessTokenPayload> | null | undefined,
  ): Promise<boolean> {
    if (!payload || !Number.isInteger(payload.userId) || !payload.role)
      return false;

    const account = await this.prismaService.user.findUnique({
      where: { id: payload.userId },
      select: { role: true, refreshToken: true },
    });

    return !!account && account.role === payload.role && !!account.refreshToken;
  }
}
