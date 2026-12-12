import { useId, useRef, useState } from "react";
import { File, FileImage, FileSpreadsheet, FileText, Paperclip, Presentation, RefreshCw, X } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import type { useUploadRules } from "../../services/hooks/use-chat.service";
import type { AttachmentUploads, UploadEntry } from "../../services/chat/use-attachment-uploads";
import { acceptAttribute, formatSize, formatsLabel, quotaSummary, uploadStateLabel } from "../../utils/chat-files";
import type { ChatAttachmentKind } from "../../interfaces/Chat";

export const KindIcon = ({ kind, className = "h-5 w-5" }: { kind: ChatAttachmentKind | null; className?: string }) => {
  switch (kind) {
    case "image":
      return <FileImage className={className} aria-hidden="true" />;
    case "spreadsheet":
      return <FileSpreadsheet className={className} aria-hidden="true" />;
    case "presentation":
      return <Presentation className={className} aria-hidden="true" />;
    case "pdf":
    case "document":
    case "text":
      return <FileText className={className} aria-hidden="true" />;
    default:
      return <File className={className} aria-hidden="true" />;
  }
};

interface ButtonProps {
  uploads: AttachmentUploads;
  quota: ReturnType<typeof useUploadRules>["quota"];
  disabled?: boolean;
  onErrors: (errors: string[]) => void;
}

/** Bouton « Joindre des fichiers » (sélecteur natif, plusieurs fichiers). */
export const AttachmentButton = ({ uploads, quota, disabled = false, onErrors }: ButtonProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const full = !!quota && uploads.entries.length >= quota.filesPerMessage;
  const blocked = disabled || !quota || !quota.canUpload || full;
  const reason = !quota
    ? "Pièces jointes indisponibles pour le moment."
    : !quota.canUpload
      ? "Vous ne pouvez pas joindre de fichier dans cette conversation."
      : full
        ? `${quota.filesPerMessage} fichiers au maximum par message.`
        : undefined;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        accept={quota ? acceptAttribute(quota.formats) : undefined}
        onChange={async (event) => {
          const chosen = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (chosen.length > 0) onErrors(await uploads.add(chosen));
        }}
      />
      <button
        type="button"
        disabled={blocked}
        onClick={() => inputRef.current?.click()}
        aria-label="Joindre des fichiers"
        aria-describedby={reason ? hintId : undefined}
        title={reason ?? "Joindre des fichiers"}
        className="rounded-lg p-2 text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Paperclip className="h-5 w-5" aria-hidden="true" />
      </button>
      {reason && (
        <span id={hintId} className="sr-only">
          {reason}
        </span>
      )}
    </>
  );
};

const TONE: Record<UploadEntry["status"], "neutral" | "info" | "brand" | "danger"> = {
  processing: "neutral",
  queued: "neutral",
  uploading: "info",
  scanning: "info",
  available: "brand",
  rejected: "danger",
  error: "danger",
};

const UploadRow = ({ entry, onRemove, onRetry }: { entry: UploadEntry; onRemove: () => void; onRetry: () => void }) => {
  const label = uploadStateLabel(entry.status, entry.progress, entry.detail);
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line bg-surface p-2">
      {entry.previewUrl ? (
        <img src={entry.previewUrl} alt={`Aperçu de ${entry.name}`} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-ink-muted">
          <KindIcon kind={entry.kind} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink" title={entry.name}>
          {entry.name}
        </p>
        <p className="text-xs text-ink-subtle">{formatSize(entry.size)}</p>
        {entry.status === "uploading" && (
          <div
            role="progressbar"
            aria-label={`Téléversement de ${entry.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(entry.progress)}
            className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100"
          >
            <div className="h-full rounded-full bg-brand-600 transition-[width] duration-200" style={{ width: `${entry.progress}%` }} />
          </div>
        )}
        <p className="mt-1" role={entry.status === "rejected" || entry.status === "error" ? "alert" : "status"}>
          <Badge tone={TONE[entry.status]}>{label}</Badge>
        </p>
      </div>
      {entry.status === "error" && (
        <button
          type="button"
          onClick={onRetry}
          aria-label={`Réessayer le téléversement de ${entry.name}`}
          className="rounded-lg p-2 text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        disabled={entry.status === "processing"}
        aria-label={`Retirer ${entry.name}`}
        className="rounded-lg p-2 text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
};

interface TrayProps {
  uploads: AttachmentUploads;
  quota: ReturnType<typeof useUploadRules>["quota"];
  errors: string[];
  onDismissErrors: () => void;
}

/** Liste des fichiers en préparation, erreurs de sélection et quotas. */
export const AttachmentTray = ({ uploads, quota, errors, onDismissErrors }: TrayProps) => {
  const [removeError, setRemoveError] = useState("");
  if (uploads.entries.length === 0 && errors.length === 0 && !removeError) return null;
  const remove = async (key: string) => {
    setRemoveError((await uploads.remove(key)) ?? "");
  };
  return (
    <div className="mb-2 flex flex-col gap-2">
      {(errors.length > 0 || removeError) && (
        <Alert>
          <ul className="list-disc pl-4">
            {[...errors, ...(removeError ? [removeError] : [])].map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              onDismissErrors();
              setRemoveError("");
            }}
            className="mt-1 font-medium underline"
          >
            Fermer ce message
          </button>
        </Alert>
      )}
      {uploads.entries.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Fichiers joints au message">
          {uploads.entries.map((entry) => (
            <UploadRow key={entry.key} entry={entry} onRemove={() => void remove(entry.key)} onRetry={() => uploads.retry(entry.key)} />
          ))}
        </ul>
      )}
      {quota && uploads.entries.length > 0 && (
        <p className="text-xs text-ink-subtle">
          {quotaSummary(quota).join(" · ")} · {uploads.entries.length} / {quota.filesPerMessage} fichier
          {quota.filesPerMessage > 1 ? "s" : ""} · {formatSize(quota.fileMax)} max par fichier ({formatsLabel(quota.formats)})
        </p>
      )}
    </div>
  );
};
