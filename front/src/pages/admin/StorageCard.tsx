import { HardDrive, TriangleAlert } from "lucide-react";
import Card from "../../components/ui/Card";
import { useStorageReport } from "../../services/hooks/use-images.service";

const formatBytes = (bytes: number): string => {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace(".", ",")} Mo`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace(".", ",")} Go`;
};

/** Stockage du serveur : disque et répartition par type de fichier (GET /admin/storage). */
const StorageCard = () => {
  const storage = useStorageReport();
  if (storage.isLoading) return null;
  if (storage.isError || !storage.data) {
    return (
      <p role="alert" className="mb-6 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
        L&apos;état du stockage n&apos;a pas pu être chargé.
      </p>
    );
  }
  const { disk, usage } = storage.data;
  const rows: [string, string][] = [
    ["Galeries d'événements", formatBytes(usage.eventGallery)],
    ["Logos, couvertures et avatars", formatBytes(usage.organizationAndAvatarImages)],
    ["Pièces jointes du chat", formatBytes(usage.chatAttachments)],
    ["Preuves de modération", formatBytes(usage.moderationEvidence)],
    [
      "Justificatifs (base de données)",
      `${usage.justificationsInDatabase.files.toLocaleString("fr-FR")} fichier(s) · ${formatBytes(usage.justificationsInDatabase.bytes)}`,
    ],
  ];
  return (
    <Card elevated className="mb-8" data-cy="storage-card">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center shrink-0" aria-hidden="true">
          <HardDrive className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-ink">Stockage</h2>
          <p className="text-sm text-ink-muted">
            {formatBytes(disk.usedBytes)} utilisés sur {formatBytes(disk.totalBytes)} ({Math.round(disk.usedPercent)} %) · {formatBytes(disk.freeBytes)} libres
          </p>
          <progress
            className="mt-2 h-2 w-full"
            value={Math.min(100, disk.usedPercent)}
            max={100}
            aria-label="Occupation du disque"
          />
        </div>
      </div>
      {disk.alert && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          Le disque dépasse le seuil d&apos;alerte ({Math.round(disk.threshold)} %) : libérez de l&apos;espace ou agrandissez le stockage.
        </p>
      )}
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-line pb-1">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="font-medium text-ink tabular-nums text-right">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
};

export default StorageCard;
