// Redimensionnement et ré-encodage des images dans le navigateur (lot 7g) : le serveur ne
// redimensionne pas. Le ré-encodage retire aussi les métadonnées EXIF/GPS. Règles pures : voir
// `chat-files.ts`.
import {
  chooseOutputFormat,
  isResizableImage,
  needsReencode,
  renameWithExtension,
  targetDimensions,
} from "./chat-files";

let webpSupport: boolean | null = null;
function supportsWebp(): boolean {
  if (webpSupport === null) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    webpSupport = canvas.toDataURL("image/webp").startsWith("data:image/webp");
  }
  return webpSupport;
}

function hasTransparency(bitmap: ImageBitmap): boolean {
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;
  context.drawImage(bitmap, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

const toBlob = (canvas: HTMLCanvasElement, mime: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

/**
 * Renvoie le fichier à téléverser : l'original s'il est léger et de taille raisonnable, sinon une
 * version redimensionnée (grand côté ≤ 2560 px) et ré-encodée. Toute impossibilité technique
 * (décodage, canvas) renvoie l'original : le serveur reste juge.
 */
export async function prepareImage(file: File): Promise<File> {
  if (!isResizableImage(file.type) || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    if (!needsReencode({ width: bitmap.width, height: bitmap.height, size: file.size })) return file;
    const { width, height, resized } = targetDimensions(bitmap.width, bitmap.height);
    const output = chooseOutputFormat({
      mime: file.type,
      hasAlpha: file.type !== "image/jpeg" && hasTransparency(bitmap),
      webpSupported: supportsWebp(),
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    if (output.mime === "image/jpeg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await toBlob(canvas, output.mime, output.quality);
    if (!blob || blob.type !== output.mime) return file;
    // Déjà compressé de façon plus efficace et pas trop grand : on garde l'original
    if (!resized && blob.size >= file.size) return file;
    return new File([blob], renameWithExtension(file.name, output.extension), {
      type: output.mime,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
}
