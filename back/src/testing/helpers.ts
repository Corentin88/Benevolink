/**
 * Utilitaires communs des tests (C6) : durées, dates à la seconde, code métier d'une erreur HTTP
 * et capture d'un échec attendu. Fichier de test uniquement (aucun import applicatif).
 */
import type { HttpException } from '@nestjs/common';

export const H = 3_600_000;
export const DAY = 86_400_000;

/** Instant situé `hours` heures avant maintenant, tronqué à la seconde (colonnes DateTime(0)). */
export const ago = (hours: number) =>
  new Date(Math.floor((Date.now() - hours * H) / 1000) * 1000);

/** Code métier (`code`) du corps d'une erreur HTTP Nest. */
export const codeOf = (e: unknown) =>
  ((e as HttpException).getResponse() as { code?: string }).code;

/** Erreur levée par `p` ; échoue si la promesse aboutit (échec attendu). */
export const fail = async (p: Promise<unknown>): Promise<unknown> => {
  try {
    await p;
  } catch (e: unknown) {
    return e;
  }
  throw new Error('Échec attendu');
};
