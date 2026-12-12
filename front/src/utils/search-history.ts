/**
 * Historique local des recherches (visiteur) : 10 entrées, 90 jours, jamais de coordonnées.
 * Fonctions pures ; l'accès au stockage reçoit l'objet `Storage` et ne lève jamais d'exception.
 */

export interface LocalSearch {
  query: string;
  /** Horodatage ms */
  at: number;
}

export const HISTORY_LIMIT = 10;
export const HISTORY_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
export const HISTORY_KEY = "bl.search-history";
export const HISTORY_OFF_KEY = "bl.search-history-off";

/** Clé de comparaison : insensible à la casse, aux accents et aux espaces multiples. */
export function normalizeQuery(query: string): string {
  return query
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Retire les entrées de plus de 90 jours. */
export function purgeOld(list: LocalSearch[], now: number): LocalSearch[] {
  return list.filter((entry) => now - entry.at <= HISTORY_MAX_AGE_MS && entry.at <= now + 60_000);
}

/** Ajoute en tête, sans doublon (casse/accents), borné à 10, purgé. */
export function addEntry(list: LocalSearch[], query: string, now: number): LocalSearch[] {
  const text = query.replace(/\s+/g, " ").trim().slice(0, 120);
  if (text.length < 2) return purgeOld(list, now).slice(0, HISTORY_LIMIT);
  const key = normalizeQuery(text);
  const rest = purgeOld(list, now).filter((entry) => normalizeQuery(entry.query) !== key);
  return [{ query: text, at: now }, ...rest].slice(0, HISTORY_LIMIT);
}

export function removeEntry(list: LocalSearch[], query: string): LocalSearch[] {
  const key = normalizeQuery(query);
  return list.filter((entry) => normalizeQuery(entry.query) !== key);
}

/** Lecture tolérante d'une valeur stockée (JSON invalide ou forme inattendue → liste vide). */
export function parseStored(raw: string | null, now: number): LocalSearch[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const list = data.filter(
      (item): item is LocalSearch =>
        !!item && typeof item.query === "string" && typeof item.at === "number" && Number.isFinite(item.at),
    );
    return purgeOld(list, now).slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export function loadHistory(storage: Pick<Storage, "getItem"> | null, now = Date.now()): LocalSearch[] {
  try {
    return parseStored(storage?.getItem(HISTORY_KEY) ?? null, now);
  } catch {
    return [];
  }
}

export function saveHistory(storage: Pick<Storage, "setItem"> | null, list: LocalSearch[]): void {
  try {
    storage?.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_LIMIT)));
  } catch {
    /* stockage indisponible : l'historique est simplement perdu */
  }
}

export function clearHistory(storage: Pick<Storage, "removeItem"> | null): void {
  try {
    storage?.removeItem(HISTORY_KEY);
  } catch {
    /* ignoré */
  }
}

export function isHistoryDisabled(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return storage?.getItem(HISTORY_OFF_KEY) === "1";
  } catch {
    return false;
  }
}

/** Accès sûr à localStorage (navigation privée, stockage bloqué…). */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
