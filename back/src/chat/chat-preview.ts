import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Lot 7j — jetons d'aperçu des pièces jointes (PDF, images) : URL courte durée servie par
 * l'ORIGINE DE L'API (jamais un blob dans l'origine du front), liée au compte et au fichier,
 * droits du salon revérifiés à chaque lecture. Signature HMAC-SHA256 dérivée du secret serveur.
 */
export const PREVIEW_TTL_MS = 60_000;

function key() {
  const secret = process.env.SECRET_KEY;
  if (!secret) throw new Error('SECRET_KEY manquant');
  return createHmac('sha256', secret).update('chat-preview:v1').digest();
}

const sign = (payload: string) =>
  createHmac('sha256', key()).update(payload).digest('base64url');

export function previewToken(
  attachmentId: number,
  userId: number,
  now = Date.now(),
) {
  const exp = now + PREVIEW_TTL_MS;
  const payload = `${attachmentId}.${userId}.${exp}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(exp) };
}

/** Compte du jeton s'il est valide pour CE fichier et non expiré, sinon null. */
export function verifyPreviewToken(
  token: string,
  attachmentId: number,
  now = Date.now(),
): number | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [id, user, exp, mac] = parts;
  if (Number(id) !== attachmentId) return null;
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt < now) return null;
  const expected = Buffer.from(sign(`${id}.${user}.${exp}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given))
    return null;
  const userId = Number(user);
  return Number.isInteger(userId) && userId > 0 ? userId : null;
}
