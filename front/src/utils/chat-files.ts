// Règles pures des pièces jointes du chat (lot 7g) : formats, contrôles avant envoi, tailles,
// redimensionnement des images, libellés d'état. Aucune dépendance au DOM (testé en unitaire).
import type { ChatAttachmentKind, ChatAttachmentQuota } from "../interfaces/Chat";

export const IMAGE_MAX_SIDE = 2560;
export const IMAGE_MAX_BYTES = 1.5 * 1024 * 1024;
/** Au-delà, l'image n'est même pas décodée dans le navigateur */
export const IMAGE_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
export const UPLOAD_PARALLEL = 2;

// ── Formats ──

const EXTENSION_KIND: Record<string, ChatAttachmentKind> = {
  jpg: "image",
  jpeg: "image",
  png: "image",
  webp: "image",
  pdf: "pdf",
  docx: "document",
  odt: "document",
  txt: "text",
  csv: "text",
  xlsx: "spreadsheet",
  ods: "spreadsheet",
  pptx: "presentation",
  odp: "presentation",
};

export const KIND_LABELS: Record<ChatAttachmentKind, string> = {
  image: "Image",
  pdf: "PDF",
  document: "Document",
  spreadsheet: "Tableur",
  presentation: "Présentation",
  text: "Texte",
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 || dot === name.length - 1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** `jpg` et `jpeg` sont équivalents */
function canonicalExtension(extension: string): string {
  return extension === "jpg" ? "jpeg" : extension;
}

export function kindOfFileName(name: string): ChatAttachmentKind | null {
  return EXTENSION_KIND[extensionOf(name)] ?? null;
}

/** Valeur de l'attribut `accept` dérivée des formats du quota (extensions, `jpeg` → `.jpg,.jpeg`). */
export function acceptAttribute(formats: string[]): string {
  const list: string[] = [];
  for (const format of formats) {
    const ext = format.toLowerCase().replace(/^\./, "");
    if (ext === "jpeg" || ext === "jpg") {
      for (const alias of [".jpg", ".jpeg"]) if (!list.includes(alias)) list.push(alias);
    } else if (!list.includes(`.${ext}`)) list.push(`.${ext}`);
  }
  return list.join(",");
}

export function formatsLabel(formats: string[]): string {
  return formats
    .map((f) => f.toUpperCase())
    .join(", ");
}

export function isFormatAllowed(name: string, formats: string[]): boolean {
  const ext = canonicalExtension(extensionOf(name));
  return ext !== "" && formats.some((f) => canonicalExtension(f.toLowerCase().replace(/^\./, "")) === ext);
}

// ── Tailles ──

/** « 850 o », « 12 Ko », « 1,5 Mo », « 2 Go » (base 1024). */
export function formatSize(bytes: number): string {
  const value = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (value < 1024) return `${Math.round(value)} o`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} Ko`;
  const unit = value < 1024 ** 3 ? 1024 ** 2 : 1024 ** 3;
  const rounded = Math.round((value / unit) * 10) / 10;
  return `${String(rounded).replace(".", ",")} ${unit === 1024 ** 2 ? "Mo" : "Go"}`;
}

// ── Contrôles avant envoi ──

export function checkFormat(name: string, formats: string[]): string | null {
  if (isFormatAllowed(name, formats)) return null;
  const ext = extensionOf(name);
  return `« ${name} » : format ${ext ? `.${ext} ` : ""}non autorisé (autorisés : ${formatsLabel(formats)}).`;
}

export function checkSize(name: string, size: number, fileMax: number): string | null {
  if (size <= 0) return `« ${name} » est vide.`;
  if (size > fileMax) return `« ${name} » (${formatSize(size)}) dépasse la taille maximale de ${formatSize(fileMax)} par fichier.`;
  return null;
}

export function checkCount(name: string, currentCount: number, max: number): string | null {
  if (currentCount >= max)
    return `« ${name} » : ${max} fichier${max > 1 ? "s" : ""} au maximum par message.`;
  return null;
}

/** Quotas restants ; `pendingBytes` = octets déjà en file d'envoi mais pas encore comptés par le serveur. */
export function checkQuotas(name: string, size: number, quota: ChatAttachmentQuota, pendingBytes = 0): string | null {
  const wanted = size + pendingBytes;
  if (quota.usedDay + wanted > quota.perDay)
    return `« ${name} » : quota quotidien dépassé (${formatSize(quota.usedDay)} utilisés sur ${formatSize(quota.perDay)} aujourd'hui).`;
  if (quota.usedEvent + wanted > quota.perEvent)
    return `« ${name} » : votre quota pour cet événement est dépassé (${formatSize(quota.usedEvent)} utilisés sur ${formatSize(quota.perEvent)}).`;
  if (quota.eventUsed + wanted > quota.eventTotal)
    return `« ${name} » : l'espace de fichiers de cet événement est plein (${formatSize(quota.eventUsed)} sur ${formatSize(quota.eventTotal)}).`;
  return null;
}

export function quotaSummary(quota: ChatAttachmentQuota): string[] {
  return [
    `${formatSize(quota.usedDay)} utilisés sur ${formatSize(quota.perDay)} aujourd'hui`,
    `${formatSize(quota.usedEvent)} utilisés sur ${formatSize(quota.perEvent)} pour cet événement`,
  ];
}

// ── Redimensionnement des images (côté navigateur) ──

export function isResizableImage(mime: string): boolean {
  return mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";
}

export function targetDimensions(width: number, height: number, maxSide = IMAGE_MAX_SIDE) {
  const longest = Math.max(width, height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: scale < 1,
  };
}

/** Ré-encodage nécessaire : grand côté > 2560 px ou fichier > 1,5 Mo. */
export function needsReencode(image: { width: number; height: number; size: number }): boolean {
  return Math.max(image.width, image.height) > IMAGE_MAX_SIDE || image.size > IMAGE_MAX_BYTES;
}

export interface OutputFormat {
  mime: "image/jpeg" | "image/webp" | "image/png";
  quality: number | undefined;
  extension: "jpg" | "webp" | "png";
}

/** JPEG 0,85 ; PNG/WebP avec transparence → WebP 0,9 (sinon PNG). */
export function chooseOutputFormat(input: { mime: string; hasAlpha: boolean; webpSupported: boolean }): OutputFormat {
  if (input.mime === "image/jpeg" || !input.hasAlpha) return { mime: "image/jpeg", quality: 0.85, extension: "jpg" };
  return input.webpSupported
    ? { mime: "image/webp", quality: 0.9, extension: "webp" }
    : { mime: "image/png", quality: undefined, extension: "png" };
}

export function renameWithExtension(name: string, extension: string): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}.${extension}`;
}

// ── Libellés d'état ──

export type UploadStatus = "processing" | "queued" | "uploading" | "scanning" | "available" | "rejected" | "error";

export function uploadStateLabel(status: UploadStatus, progress: number, detail?: string | null): string {
  switch (status) {
    case "processing":
      return "Préparation de l'image…";
    case "queued":
      return "En attente de téléversement";
    case "uploading":
      return `Téléversement… ${Math.round(progress)} %`;
    case "scanning":
      return "Analyse antivirus en cours";
    case "available":
      return "Prêt";
    case "rejected":
      return `Refusé${detail ? ` : ${detail}` : ""}`;
    case "error":
      return `Échec${detail ? ` : ${detail}` : ""}`;
  }
}

/** Envoi du message possible : tous les fichiers sont téléversés (analyse en cours ou terminée). */
export function uploadsReady(statuses: UploadStatus[]): boolean {
  return statuses.every((s) => s === "scanning" || s === "available");
}

/** Statut de justificatif (désistement tardif, contestation de présence) : lot 7g */
export type ScanStatus = "legacy" | "pending" | "clean" | "infected" | "failed";

export function scanStatusMeta(status: ScanStatus | null | undefined): { label: string; tone: "info" | "danger"; blocked: boolean } | null {
  if (status === "pending") return { label: "Analyse en cours", tone: "info", blocked: true };
  if (status === "infected" || status === "failed") return { label: "Refusé", tone: "danger", blocked: true };
  return null;
}

export const SCANNING_MESSAGE = "Analyse antivirus en cours, réessayez dans un instant.";
