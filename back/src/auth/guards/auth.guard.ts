import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, PUBLIC_ALLOWED_ROLES_KEY } from 'src/utils/decorators/public-decorators';
import { SessionService } from '../session.service';

@Injectable()
export class AuthGuard implements CanActivate {
    constructor(private jwtService: JwtService, private reflector: Reflector, private sessionService: SessionService) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const isPublic = this.reflector.getAllAndOverride<boolean>(
            IS_PUBLIC_KEY,
            [context.getHandler(), context.getClass()],
        );

        const allowedRoles = this.reflector.getAllAndOverride<string[]>(
            PUBLIC_ALLOWED_ROLES_KEY,
            [context.getHandler(), context.getClass()],
        );
        const request = context.switchToHttp().getRequest();
        const token = this.extractTokenFromHeader(request);
        if (!token) {
            if (isPublic) return true;
            throw new UnauthorizedException('Token manquant');
        }

        let payload;
        try {
            payload = await this.jwtService.verifyAsync(token, {
                secret: process.env.SECRET_KEY,
                algorithms: ['HS256'], // algorithme utilisé à la signature (AuthService._createUserTokens)
            });
        } catch {
            if (isPublic) return true;
            throw new UnauthorizedException('Token invalide');
        }

        // Jeton bien signé mais révoqué (compte supprimé, rôle modifié, déconnexion) :
        // traité comme absent sur une route publique, refusé ailleurs.
        if (!await this.sessionService.isActive(payload)) {
            if (isPublic) return true;
            throw new UnauthorizedException('Session révoquée');
        }
        request['user'] = payload;

        // Si route publique avec rôles autorisés
        if (isPublic && allowedRoles?.length) {
            const userRole = request.user?.role;
            return allowedRoles.includes(userRole);
        }

        return true;
    }

    private extractTokenFromHeader(request: Request): string | undefined {
        const [type, token] = request.headers.authorization?.split(' ') ?? [];
        return type === 'Bearer' ? token : undefined;
    }
}
