/**
 * Règles pures des candidatures, listes d'attente et désistements (lot 4a).
 * Aucune dépendance Prisma : testables unitairement.
 */

/** Désistement tardif : à 48 h ou moins du début du créneau (règle validée lot 4a). */
export const LATE_WITHDRAWAL_HOURS = 48;
/** Durée de validité d'une place proposée à la liste d'attente [PROPOSÉ V1]. */
export const OFFER_TTL_HOURS = 24;
/** Justificatif : 2 Mo maximum, PDF / PNG / JPEG ; contenu effacé après examen [PROPOSÉ V1]. */
export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
export const ATTACHMENT_RETENTION_DAYS = 60;
export const ATTACHMENT_RETENTION_AFTER_REVIEW_DAYS = 30;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function hoursBefore(slotStart: Date, now: Date): number {
  return Math.floor((slotStart.getTime() - now.getTime()) / HOUR);
}

/** Tardif : le début du créneau est dans 48 h ou moins. */
export function isLateWithdrawal(slotStart: Date, now: Date): boolean {
  return slotStart.getTime() - now.getTime() <= LATE_WITHDRAWAL_HOURS * HOUR;
}

/** Expiration d'une proposition : 24 h, au plus tard au début du créneau. */
export function offerExpiry(slotStart: Date, now: Date): Date {
  return new Date(
    Math.min(now.getTime() + OFFER_TTL_HOURS * HOUR, slotStart.getTime()),
  );
}

/** Places libres : capacité − affectations qui occupent une place − propositions ouvertes. */
export function freeSeats(
  capacity: number,
  held: number,
  pendingOffers: number,
): number {
  return Math.max(capacity - held - pendingOffers, 0);
}

export function attachmentPurgeDate(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY);
}

/**
 * Type réel d'un justificatif d'après sa signature (le type annoncé par le navigateur n'est
 * jamais cru). null : format refusé.
 */
export function sniffAttachmentType(data: Buffer): string | null {
  if (data.length >= 5 && data.subarray(0, 5).toString('latin1') === '%PDF-')
    return 'application/pdf';
  if (
    data.length >= 8 &&
    data
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  )
    return 'image/jpeg';
  return null;
}

/** Nom de fichier affichable : sans chemin, sans caractères de contrôle, 150 caractères. */
export function safeFileName(name: string | undefined, mime: string): string {
  const ext =
    mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
  const base = (name ?? '')
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .trim()
    .slice(0, 140);
  return base || `justificatif.${ext}`;
}
