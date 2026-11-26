/**
 * Images choisies PENDANT la création d'une association ou d'un événement : rien n'est envoyé au
 * serveur avant la création de l'entité (aucun fichier temporaire à nettoyer en cas d'abandon).
 * Une fois l'entité créée, les images sont envoyées une à une par les routes existantes (droits,
 * quotas, antivirus inchangés) ; un échec n'annule pas la création et est signalé à l'utilisateur.
 */

export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const COVER_MAX_BYTES = 10 * 1024 * 1024;
export const GALLERY_MAX_BYTES = 10 * 1024 * 1024;
export const GALLERY_MAX = 10;
export const ALT_MAX = 150;

export interface PendingImage {
  key: string;
  file: File;
  /** URL locale d'aperçu (URL.createObjectURL), révoquée au retrait ou au démontage */
  preview: string;
  /** Texte alternatif (galerie) */
  alt: string;
}

/** Déplace un élément (réorganisation de la galerie) ; indices hors bornes = liste inchangée. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Place l'image choisie en tête : la première image de la galerie est la couverture. */
export function makeCover<T>(list: readonly T[], index: number): T[] {
  return moveItem(list, index, 0);
}

export interface FinalizeFailure {
  name: string;
  message: string;
}

/**
 * Envoie les images dans l'ordre choisi (l'API les range à la suite : l'ordre envoyé est l'ordre
 * final), puis le texte alternatif de chaque image reçue. Ne s'interrompt jamais au premier échec.
 */
export async function finalizeGallery<M extends { id: number }>(
  items: readonly PendingImage[],
  upload: (file: File, index: number) => Promise<M>,
  setAlt: (media: M, alt: string) => Promise<unknown>,
  describe: (error: unknown) => string,
): Promise<{ uploaded: number; failures: FinalizeFailure[] }> {
  const failures: FinalizeFailure[] = [];
  let uploaded = 0;
  for (const [index, item] of items.entries()) {
    let media: M;
    try {
      media = await upload(item.file, index);
      uploaded++;
    } catch (error) {
      failures.push({ name: item.file.name, message: describe(error) });
      continue;
    }
    const alt = item.alt.trim().slice(0, ALT_MAX);
    if (!alt) continue;
    try {
      await setAlt(media, alt);
    } catch (error) {
      failures.push({ name: item.file.name, message: `texte alternatif non enregistré (${describe(error)})` });
    }
  }
  return { uploaded, failures };
}

/** Résumé lisible des échecs, affiché sur la page de modification après la création. */
export function failureSummary(failures: readonly FinalizeFailure[]): string {
  if (failures.length === 0) return "";
  const list = failures.map((f) => `« ${f.name} » : ${f.message}`).join(" ; ");
  return failures.length === 1
    ? `Une image n'a pas pu être ajoutée — ${list}. Vous pouvez la reprendre ci-dessous.`
    : `${failures.length} images n'ont pas pu être ajoutées — ${list}. Vous pouvez les reprendre ci-dessous.`;
}
