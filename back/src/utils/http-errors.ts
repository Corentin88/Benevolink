import { ConflictException } from '@nestjs/common';

/**
 * 409 au format commun de l'API : `{ statusCode, error, message, code, ...extra }`. `extra`
 * ajoute des propriétés métier à la réponse (identifiants en conflit, détails).
 */
export function conflict(message: string, code: string, extra: object = {}) {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
    ...extra,
  });
}
