// Adresses des images servies par l'API (logo, couverture, avatar) : règles pures, testables sous node.
// La base de l'API est passée en paramètre (`API_URL` lit `import.meta.env`, absent sous node).

const cleanBase = (base: string) => base.replace(/\/+$/, "");

/** Adresse d'une variante : `src` = « /images/<clé> » (sans largeur). */
export function apiImageUrl(base: string, src: string, width: number): string {
  return `${cleanBase(base)}${src}/w/${width}`;
}

/** Attribut `srcset` d'une image servie par l'API, une entrée par variante. */
export function srcSet(base: string, src: string, variants: number[]): string {
  return variants.map((w) => `${apiImageUrl(base, src, w)} ${w}w`).join(", ");
}

/** Plus grande variante inférieure ou égale à `max`, sinon la plus petite (ou `fallback`). */
export function pickVariant(variants: number[], max: number, fallback = 400): number {
  const sorted = [...variants].sort((a, b) => a - b);
  if (sorted.length === 0) return fallback;
  const fitting = sorted.filter((w) => w <= max);
  return fitting.length > 0 ? fitting[fitting.length - 1] : sorted[0];
}

const EXTERNAL_DEFAULT_HOSTS = ["static.vecteezy.com"];

/**
 * Photo de profil → URL affichable ou `null` (avatar par défaut local).
 * - chemin « /images/… » de l'API : préfixé par la base ;
 * - URL http(s) externe historique : conservée, sauf l'ancienne image par défaut (vecteezy) ;
 * - vide ou tout autre schéma (javascript:, data:, //hôte…) : null.
 */
export function avatarUrl(base: string, profilPicture: string | null | undefined): string | null {
  const value = (profilPicture ?? "").trim();
  if (!value) return null;
  if (/^\/images\/[^\s?#]+$/.test(value) && !value.includes("..")) return `${cleanBase(base)}${value}`;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (EXTERNAL_DEFAULT_HOSTS.includes(url.hostname.toLowerCase())) return null;
      return value;
    } catch {
      return null;
    }
  }
  return null;
}

/** Une URL externe (donc sans en-tête de référent à transmettre) ? */
export const isExternalImage = (url: string): boolean => /^https?:\/\//i.test(url);

/** Initiales (2 lettres max) pour l'avatar par défaut. */
export function initials(first?: string | null, last?: string | null): string {
  return `${(first ?? "").trim().charAt(0)}${(last ?? "").trim().charAt(0)}`.toUpperCase() || "?";
}

// ── Contrôle local avant envoi ──
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type ImageCheck = { ok: true } | { ok: false; code: "TYPE" | "SIZE" | "EMPTY"; message: string };

const formatMo = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10}`.replace(".", ",");

export function checkImageFile(file: { type: string; size: number }, maxBytes: number): ImageCheck {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, code: "TYPE", message: "Format non accepté : choisissez une image JPEG, PNG ou WebP." };
  }
  if (file.size <= 0) return { ok: false, code: "EMPTY", message: "Ce fichier est vide." };
  if (file.size > maxBytes) {
    return { ok: false, code: "SIZE", message: `Image trop lourde : ${formatMo(maxBytes)} Mo maximum.` };
  }
  return { ok: true };
}

const UPLOAD_ERRORS: Record<string, string> = {
  FILE_TOO_LARGE: "Image trop lourde pour ce type d'image.",
  TYPE_MISMATCH: "Le contenu du fichier ne correspond pas à son format (JPEG, PNG ou WebP).",
  IMAGE_INVALID: "Image illisible ou invalide.",
  FILE_EMPTY: "Ce fichier est vide.",
  MEDIA_LIMIT: "Limite atteinte : 10 images par événement.",
};

/** Message lisible d'un code d'erreur d'envoi (message de repli si le code est inconnu). */
export function uploadErrorMessage(code: string | undefined, fallback: string): string {
  return (code && UPLOAD_ERRORS[code]) || fallback;
}
