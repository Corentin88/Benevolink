import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Star, Trash2, TriangleAlert } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import { api } from "../../services/utils/axios-client";
import { useEventMedia, useEventMediaActions } from "../../services/hooks/use-discovery.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { EventMedia } from "../../interfaces/Discovery";

const MAX_IMAGES = 10;
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

const ERROR_MESSAGES: Record<string, string> = {
  MEDIA_LIMIT: "Limite atteinte : 10 images par événement.",
  IMAGE_INVALID: "Image illisible ou invalide.",
  TYPE_MISMATCH: "Le contenu du fichier ne correspond pas à son format (JPEG, PNG ou WebP).",
  FILE_TOO_LARGE: "Fichier trop volumineux (10 Mo maximum).",
};

/** Miniature chargée avec le jeton de session (les images d'un brouillon ne sont pas publiques). */
function useThumbnail(media: EventMedia): string | null {
  const [state, setState] = useState<{ id: number; url: string } | null>(null);
  const available = media.status === undefined || media.status === "available";
  useEffect(() => {
    if (!available) return;
    let cancelled = false;
    let created: string | null = null;
    api
      .get(`media/${media.id}/w/400`, { responseType: "blob", skipNotFoundRedirect: true })
      .then(({ data }) => {
        if (cancelled) return;
        created = URL.createObjectURL(data as Blob);
        setState({ id: media.id, url: created });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [media.id, available]);
  return available && state?.id === media.id ? state.url : null;
}

const STATUS_LABEL: Record<NonNullable<EventMedia["status"]>, { text: string; tone: "info" | "danger" | "brand" }> = {
  quarantined: { text: "Analyse en cours", tone: "info" },
  rejected: { text: "Refusée", tone: "danger" },
  infected: { text: "Refusée (analyse de sécurité)", tone: "danger" },
  available: { text: "Disponible", tone: "brand" },
};

interface RowProps {
  media: EventMedia;
  index: number;
  total: number;
  busy: boolean;
  onMove: (from: number, to: number) => void;
  onCover: () => void;
  onDelete: () => void;
  onAlt: (alt: string | null) => Promise<void>;
  onDragStart: (index: number) => void;
  onDropOn: (index: number) => void;
}

const MediaRow = ({ media, index, total, busy, onMove, onCover, onDelete, onAlt, onDragStart, onDropOn }: RowProps) => {
  const url = useThumbnail(media);
  const altId = useId();
  const [alt, setAlt] = useState(media.alt ?? "");
  const [saving, setSaving] = useState(false);
  const status = media.status ?? "available";
  const dirty = alt.trim() !== (media.alt ?? "");
  return (
    <li
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={() => onDropOn(index)}
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 sm:flex-row"
      data-cy="gallery-item"
    >
      <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-lg bg-gray-100 sm:w-40">
        {url ? (
          <img src={url} alt={media.alt ?? `Image ${index + 1}`} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-ink-subtle">
            {status === "quarantined" ? <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" /> : <TriangleAlert className="h-6 w-6" aria-hidden="true" />}
          </div>
        )}
        {index === 0 && status === "available" && (
          <span className="absolute left-1.5 top-1.5">
            <Badge tone="brand">Couverture</Badge>
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_LABEL[status].tone}>{STATUS_LABEL[status].text}</Badge>
          <span className="text-xs text-ink-subtle">
            Position {index + 1} sur {total}
          </span>
        </div>
        <label htmlFor={altId} className="text-xs font-medium text-ink">
          Texte alternatif (décrit l'image aux personnes qui ne la voient pas)
        </label>
        <div className="flex gap-2">
          <input
            id={altId}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            maxLength={200}
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={!dirty}
            loading={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onAlt(alt.trim() || null);
              } finally {
                setSaving(false);
              }
            }}
          >
            Enregistrer
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<ArrowUp className="h-3.5 w-3.5" />} disabled={busy || index === 0} onClick={() => onMove(index, index - 1)} aria-label={`Monter l'image ${index + 1}`}>
            Monter
          </Button>
          <Button size="sm" variant="secondary" icon={<ArrowDown className="h-3.5 w-3.5" />} disabled={busy || index === total - 1} onClick={() => onMove(index, index + 1)} aria-label={`Descendre l'image ${index + 1}`}>
            Descendre
          </Button>
          {index > 0 && status === "available" && (
            <Button size="sm" variant="secondary" icon={<Star className="h-3.5 w-3.5" />} disabled={busy} onClick={onCover}>
              Définir comme couverture
            </Button>
          )}
          <Button size="sm" variant="danger-soft" icon={<Trash2 className="h-3.5 w-3.5" />} disabled={busy} onClick={onDelete} aria-label={`Supprimer l'image ${index + 1}`}>
            Supprimer
          </Button>
        </div>
      </div>
    </li>
  );
};

interface UploadState {
  key: number;
  name: string;
  progress: number;
  error: string;
}

/** Galerie d'un événement (équipe) : téléversement, ordre, couverture, texte alternatif, suppression. */
const EventGalleryManager = ({ eventId }: { eventId: number }) => {
  const media = useEventMedia(eventId);
  const actions = useEventMediaActions(eventId);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [error, setError] = useState("");
  const [toDelete, setToDelete] = useState<EventMedia | null>(null);
  const dragFrom = useRef<number | null>(null);
  const inputId = useId();
  const list = media.data ?? [];
  const busy = actions.reorder.isPending || actions.remove.isPending;
  const uploading = uploads.some((u) => !u.error);

  const move = async (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    const ids = list.map((m) => m.id);
    const [item] = ids.splice(from, 1);
    ids.splice(to, 0, item);
    setError("");
    try {
      await actions.reorder.mutateAsync(ids);
    } catch (e) {
      setError(getApiErrorMessage(e, "L'ordre n'a pas pu être enregistré."));
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError("");
    let count = list.length;
    for (const file of Array.from(files)) {
      const key = Date.now() + Math.random();
      if (!ACCEPTED.includes(file.type)) {
        setError("Formats acceptés : JPEG, PNG ou WebP.");
        continue;
      }
      if (file.size > MAX_BYTES) {
        setError(`« ${file.name} » dépasse 10 Mo.`);
        continue;
      }
      if (count >= MAX_IMAGES) {
        setError(ERROR_MESSAGES.MEDIA_LIMIT);
        break;
      }
      count++;
      setUploads((u) => [...u, { key, name: file.name, progress: 0, error: "" }]);
      try {
        await actions.upload.mutateAsync({
          file,
          onProgress: (ratio) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: ratio } : x))),
        });
        setUploads((u) => u.filter((x) => x.key !== key));
      } catch (e) {
        const message = ERROR_MESSAGES[getApiErrorCode(e) ?? ""] ?? getApiErrorMessage(e, "Le téléversement a échoué.");
        setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: message } : x)));
        count--;
      }
    }
  };

  return (
    <section aria-labelledby="evt-gallery" className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-6" data-cy="gallery-manager">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <h2 id="evt-gallery" className="text-lg font-semibold text-ink">
            Galerie photos
          </h2>
          <p className="text-xs text-ink-subtle">JPEG, PNG ou WebP, 10 Mo maximum, {MAX_IMAGES} images. La première image est la couverture.</p>
        </div>
        <div>
          <input
            id={inputId}
            type="file"
            multiple
            accept={ACCEPTED.join(",")}
            className="sr-only peer"
            disabled={list.length >= MAX_IMAGES || uploading}
            onChange={(e) => {
              onFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <label
            htmlFor={inputId}
            className="ds-motion inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            Ajouter des photos
          </label>
        </div>
      </div>

      {error && <Alert>{error}</Alert>}
      {media.isError && <Alert>La galerie n'a pas pu être chargée.</Alert>}

      {uploads.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Téléversements en cours">
          {uploads.map((u) => (
            <li key={u.key} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-ink">{u.name}</span>
                {u.error ? (
                  <button type="button" className="text-xs underline" onClick={() => setUploads((all) => all.filter((x) => x.key !== u.key))}>
                    Fermer
                  </button>
                ) : (
                  <span className="text-xs text-ink-subtle">{Math.round(u.progress * 100)} %</span>
                )}
              </div>
              {u.error ? (
                <p role="alert" className="text-xs text-red-700">
                  {u.error}
                </p>
              ) : (
                <progress className="h-1.5 w-full" value={u.progress} max={1} aria-label={`Téléversement de ${u.name}`} />
              )}
            </li>
          ))}
        </ul>
      )}

      {media.isLoading ? (
        <p className="text-sm text-ink-muted">Chargement de la galerie…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-ink-muted">Aucune photo : un visuel neutre sera affiché.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((m, index) => (
            <MediaRow
              key={m.id}
              media={m}
              index={index}
              total={list.length}
              busy={busy}
              onMove={move}
              onCover={() => move(index, 0)}
              onDelete={() => setToDelete(m)}
              onAlt={async (alt) => {
                setError("");
                try {
                  await actions.alt.mutateAsync({ id: m.id, alt });
                } catch (e) {
                  setError(getApiErrorMessage(e, "Le texte alternatif n'a pas pu être enregistré."));
                }
              }}
              onDragStart={(i) => (dragFrom.current = i)}
              onDropOn={(i) => {
                if (dragFrom.current !== null) move(dragFrom.current, i);
                dragFrom.current = null;
              }}
            />
          ))}
        </ul>
      )}
      {list.some((m) => m.status === "quarantined") && (
        <p className="text-xs text-ink-subtle" role="status">
          Analyse de sécurité en cours : la liste se met à jour automatiquement.
        </p>
      )}

      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Supprimer cette image ?"
        message="Elle sera retirée de la galerie de l'événement."
        confirmLabel="Supprimer"
        tone="danger"
        loading={actions.remove.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            await actions.remove.mutateAsync(toDelete.id);
          } catch (e) {
            setError(getApiErrorMessage(e, "La suppression a échoué."));
          }
          setToDelete(null);
        }}
      />
    </section>
  );
};

export default EventGalleryManager;
