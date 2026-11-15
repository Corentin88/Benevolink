// public.decorator.ts
import { SetMetadata } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/client';

export const IS_PUBLIC_KEY = 'isPublic';
export const PUBLIC_ALLOWED_ROLES_KEY = 'publicAllowedRoles';

interface PublicOptions {
    allowRoles?: (user_role | 'guest')[];
}

export const Public = (options?: PublicOptions) => {
    // SetMetadata retourne déjà une fonction décoratrice
    const decorators = [SetMetadata(IS_PUBLIC_KEY, true)];
    if (options?.allowRoles) {
        decorators.push(SetMetadata(PUBLIC_ALLOWED_ROLES_KEY, options.allowRoles));
    }

    // On combine tous les décorateurs en un seul
    return (target: any, key?: any, descriptor?: any) => {
        decorators.forEach((decorator) => decorator(target, key, descriptor));
    };
};