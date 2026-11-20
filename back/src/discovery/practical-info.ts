import { BadRequestException } from '@nestjs/common';

/**
 * Informations pratiques facultatives (6.7) d'un événement ou d'une mission. Stockées en JSON
 * (`event.practical_info`, `task.practical_info`) : aucune n'est obligatoire. La valeur de la
 * mission prime sur celle de l'événement (`effectivePractical`).
 */
export const PRACTICAL_FLAGS = [
  'meal',
  'drinks',
  'parking',
  'accessible',
  'training',
  'equipment',
  'transport',
  'expenses',
] as const;
export type PracticalFlag = (typeof PRACTICAL_FLAGS)[number];

export type PracticalInfo = {
  meal?: boolean;
  drinks?: boolean;
  parking?: boolean;
  accessible?: boolean;
  training?: boolean;
  equipment?: boolean;
  transport?: boolean;
  expenses?: boolean;
  dressCode?: string;
  minAge?: number;
};

/**
 * Valide et nettoie une saisie : booléens connus, tenue ≤ 120 caractères, âge 1..99. Clés
 * inconnues refusées. `null` / objet vide = aucune information.
 */
export function sanitizePractical(raw: unknown): PracticalInfo | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new BadRequestException('Informations pratiques invalides');
  const out: PracticalInfo = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === null || value === undefined || value === '') continue;
    if ((PRACTICAL_FLAGS as readonly string[]).includes(key)) {
      if (typeof value !== 'boolean')
        throw new BadRequestException(
          `Information pratique « ${key} » invalide`,
        );
      out[key as PracticalFlag] = value;
    } else if (key === 'dressCode') {
      if (typeof value !== 'string' || value.trim().length > 120)
        throw new BadRequestException('Tenue : 120 caractères au plus');
      if (value.trim()) out.dressCode = value.trim();
    } else if (key === 'minAge') {
      if (
        !Number.isInteger(value) ||
        (value as number) < 1 ||
        (value as number) > 99
      )
        throw new BadRequestException('Âge minimum invalide (1 à 99)');
      out.minAge = value as number;
    } else
      throw new BadRequestException(`Information pratique inconnue : ${key}`);
  }
  return Object.keys(out).length ? out : null;
}

/** Lecture tolérante d'une valeur stockée (JSON) : seules les clés valides sont gardées. */
export function readPractical(raw: unknown): PracticalInfo {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: PracticalInfo = {};
  for (const key of PRACTICAL_FLAGS)
    if (typeof src[key] === 'boolean') out[key] = src[key];
  if (typeof src.dressCode === 'string') out.dressCode = src.dressCode;
  if (typeof src.minAge === 'number') out.minAge = src.minAge;
  return out;
}

/** Valeurs applicables à une mission : celles de la mission priment, sinon celles de l'événement. */
export function effectivePractical(
  event: PracticalInfo,
  task: PracticalInfo,
): PracticalInfo {
  return { ...event, ...task };
}

/** Filtre « informations pratiques » : toutes les informations demandées valent `true`. */
export function practicalMatches(
  info: PracticalInfo,
  wanted: readonly PracticalFlag[],
): boolean {
  return wanted.every((k) => info[k] === true);
}
