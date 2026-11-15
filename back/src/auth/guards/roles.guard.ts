// roles.guard.ts
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../utils/decorators/roles.decorators';
import { user_role } from 'prisma/generated/prisma/client';
import type { OptionalAuthRequest } from '../authenticated-request';
import {
  IS_PUBLIC_KEY,
  PUBLIC_ALLOWED_ROLES_KEY,
} from 'src/utils/decorators/public-decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  // roles.guard.ts
  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<user_role[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const publicAllowedRoles = this.reflector.getAllAndOverride<user_role[]>(
      PUBLIC_ALLOWED_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context.switchToHttp().getRequest<OptionalAuthRequest>();
    const user = request.user as { role?: user_role } | undefined;

    // Route publique SANS restriction de rôles
    if (isPublic && !publicAllowedRoles?.length) {
      return true;
    }

    // Route publique AVEC rôles autorisés
    if (isPublic && publicAllowedRoles?.length) {
      // Pas connecté → rôle guest
      const role = user?.role ?? 'guest';

      if (!publicAllowedRoles.includes(role as user_role)) {
        throw new ForbiddenException('Accès interdit (rôle insuffisant)');
      }

      return true;
    }

    // Route protégée classique
    if (!requiredRoles?.length) return true;

    if (!user?.role) {
      throw new ForbiddenException('Authentification requise');
    }

    if (!requiredRoles.includes(user.role)) {
      throw new ForbiddenException('Accès interdit (rôle insuffisant)');
    }

    return true;
  }
}
