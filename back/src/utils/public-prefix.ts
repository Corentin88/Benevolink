/**
 * Préfixe public de l'API derrière le proxy nginx du frontend (`X-Forwarded-Prefix: /api`).
 * NestJS n'a pas de préfixe global : le proxy retire `/api` avant de transmettre. Seules les URL
 * absolues construites par l'API (aperçu de pièce jointe) doivent le rajouter. Valeur stricte
 * (segments simples) ; tout autre contenu est ignoré.
 */
const SAFE_PREFIX = /^(\/[A-Za-z0-9._~-]+)+$/;

export function publicPrefix(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return '';
  const trimmed = value.trim().replace(/\/+$/, '');
  return SAFE_PREFIX.test(trimmed) && !trimmed.split('/').includes('..')
    ? trimmed
    : '';
}
