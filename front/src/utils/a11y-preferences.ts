/**
 * Préférences d'affichage pour l'accessibilité (RGAA, recette UX 3). Conservées dans le
 * navigateur : elles fonctionnent pour les visiteurs, sans compte. Appliquées par des attributs
 * `data-a11y-*` sur <html> (règles CSS dans index.css), avant le premier rendu (main.tsx).
 * Aucune n'est requise : le site respecte déjà `prefers-reduced-motion` et le zoom du navigateur.
 */

export type TextSize = "normal" | "large" | "xlarge";

export interface A11yPreferences {
  textSize: TextSize;
  /** Contraste renforcé : textes secondaires et contours assombris */
  contrast: boolean;
  /** Animations et transitions coupées, quel que soit le réglage du système */
  reduceMotion: boolean;
  /** Interlignage, espacement des lettres, mots et paragraphes augmentés (WCAG 1.4.12) */
  spacing: boolean;
  /** Liens toujours soulignés, police système sans empattement */
  readable: boolean;
}

export const DEFAULT_A11Y: A11yPreferences = {
  textSize: "normal",
  contrast: false,
  reduceMotion: false,
  spacing: false,
  readable: false,
};

export const A11Y_STORAGE_KEY = "benevolink.a11y";

const TEXT_SIZES: TextSize[] = ["normal", "large", "xlarge"];

/** Lecture tolérante : toute valeur inconnue revient à la valeur par défaut. */
export function parseA11y(raw: string | null): A11yPreferences {
  if (!raw) return { ...DEFAULT_A11Y };
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof A11yPreferences, unknown>>;
    return {
      textSize: TEXT_SIZES.includes(v.textSize as TextSize) ? (v.textSize as TextSize) : "normal",
      contrast: v.contrast === true,
      reduceMotion: v.reduceMotion === true,
      spacing: v.spacing === true,
      readable: v.readable === true,
    };
  } catch {
    return { ...DEFAULT_A11Y };
  }
}

/** Attributs posés sur <html> ; absents = comportement par défaut. */
export function a11yAttributes(p: A11yPreferences): Record<string, string | null> {
  return {
    "data-a11y-text": p.textSize === "normal" ? null : p.textSize,
    "data-a11y-contrast": p.contrast ? "high" : null,
    "data-a11y-motion": p.reduceMotion ? "reduce" : null,
    "data-a11y-spacing": p.spacing ? "wide" : null,
    "data-a11y-readable": p.readable ? "on" : null,
  };
}

export function applyA11y(p: A11yPreferences, root: HTMLElement = document.documentElement) {
  for (const [name, value] of Object.entries(a11yAttributes(p))) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
}

/** Stockage du navigateur : indisponible (navigation privée, blocage) = préférences par défaut. */
export function loadA11y(): A11yPreferences {
  try {
    return parseA11y(window.localStorage.getItem(A11Y_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_A11Y };
  }
}

export function saveA11y(p: A11yPreferences) {
  try {
    window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(p));
  } catch {
    // Préférence conservée pour la page en cours seulement
  }
}

export const isDefaultA11y = (p: A11yPreferences) =>
  (Object.keys(DEFAULT_A11Y) as (keyof A11yPreferences)[]).every((k) => p[k] === DEFAULT_A11Y[k]);
