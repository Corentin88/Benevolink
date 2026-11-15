import type { Request } from 'express';
import type { AuthUser } from './access/resource-access.service';

/** Requête d'une route protégée : l'AuthGuard global a placé l'utilisateur dans `req.user`. */
export interface AuthenticatedRequest extends Request {
  user: AuthUser;
}

/** Requête d'une route publique : `req.user` n'est présent que si un jeton valide a été fourni. */
export interface OptionalAuthRequest extends Request {
  user?: AuthUser;
}
