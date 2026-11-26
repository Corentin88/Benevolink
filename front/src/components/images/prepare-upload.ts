import { prepareImage } from "../../utils/chat-image";
import { checkImageFile, IMAGE_TYPES } from "../../utils/image-src";

export const ACCEPT = IMAGE_TYPES.join(",");

export type Prepared = { ok: true; file: File } | { ok: false; message: string };

/**
 * Contrôle local avant tout envoi : format, puis allègement navigateur des très grandes photos
 * (grand côté > 2560 px ou fichier lourd : le serveur réencode de toute façon), puis taille.
 * La taille est contrôlée sur le fichier réellement envoyé.
 */
export async function prepareForUpload(file: File, maxBytes: number): Promise<Prepared> {
  const type = checkImageFile({ type: file.type, size: Math.max(file.size, 1) }, Number.MAX_SAFE_INTEGER);
  if (!type.ok) return { ok: false, message: type.message };
  const prepared = await prepareImage(file);
  const size = checkImageFile(prepared, maxBytes);
  return size.ok ? { ok: true, file: prepared } : { ok: false, message: size.message };
}
