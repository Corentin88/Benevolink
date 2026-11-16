import { ForbiddenException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';

/**
 * Rôle attribuable via l'inscription publique : bénévole uniquement. L'activité d'organisateur
 * découle ensuite de l'appartenance à une association (BL-IDENT-01), pas d'un rôle.
 */
export const SELF_ASSIGNABLE_ROLES: readonly user_role[] = [
  user_role.volunteer,
];

/**
 * L'inscription publique (/auth/signup) n'attribue jamais de rôle privilégié, quel que soit
 * le jeton éventuellement présenté. La création d'un compte admin passe exclusivement par
 * la route administrative POST /user, protégée par @Roles(admin).
 */
export function assertSelfAssignableRole(requestedRole: user_role): void {
  if (!SELF_ASSIGNABLE_ROLES.includes(requestedRole)) {
    throw new ForbiddenException(
      "Ce rôle ne peut pas être attribué lors de l'inscription",
    );
  }
}
