import type { StorageUsage } from "../interfaces/ImageAsset";

const units = ["Ko", "Mo", "Go"];
const sizeFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const countFormat = new Intl.NumberFormat("fr-FR");

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function formatBytes(bytes: unknown): string {
  if (!isCount(bytes)) return "Mesure indisponible";
  if (bytes < 1024) return `${bytes} ${bytes <= 1 ? "octet" : "octets"}`;
  const index = bytes < 1024 ** 2 ? 0 : bytes < 1024 ** 3 ? 1 : 2;
  return `${sizeFormat.format(bytes / 1024 ** (index + 1))} ${units[index]}`;
}

const isMeasured = (usage: StorageUsage | null | undefined): usage is StorageUsage =>
  isCount(usage?.files) && isCount(usage?.bytes) && (usage.files !== 0 || usage.bytes === 0);

export function formatStorageUsage(usage: StorageUsage | null | undefined): string {
  if (!isMeasured(usage)) return "Mesure indisponible";
  if (usage.files === 0) return "Aucun fichier · 0 octet";
  return `${countFormat.format(usage.files)} ${usage.files === 1 ? "fichier" : "fichiers"} · ${formatBytes(usage.bytes)}`;
}

export function totalStorageBytes(categories: readonly (StorageUsage | null | undefined)[]): number | null {
  if (!categories.every(isMeasured)) return null;
  const total = categories.reduce((sum, category) => sum + category.bytes, 0);
  return isCount(total) ? total : null;
}
