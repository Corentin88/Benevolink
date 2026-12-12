import { useEffect, useRef, useState } from "react";
import { Loader2, TriangleAlert, X } from "lucide-react";
import Alert from "../ui/Alert";
import ConfirmDialog from "../ui/ConfirmDialog";
import ImageDropzone from "../images/ImageDropzone";
import { prepareForUpload } from "../images/prepare-upload";
import GalleryAltModal from "./GalleryAltModal";
import GalleryTile from "./GalleryTile";
import { useEventMedia, useEventMediaActions } from "../../services/hooks/use-discovery.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { uploadErrorMessage } from "../../utils/image-src";
import type { EventMedia } from "../../interfaces/Discovery";

const MAX_IMAGES = 10;
const MAX_BYTES = 10 * 1024 * 1024;
const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";

interface UploadState {
  key: number;
  name: string;
  preview: string;
  progress: number;
  error: string;
}

/** Tuile d'un envoi en cours ou refusé avant l'arrivée sur le serveur. */
const UploadTile = ({ upload, onDismiss }: { upload: UploadState; onDismiss: () => void }) => (
  <li className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line bg-surface p-1.5" data-cy="gallery-upload">
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-gray-100">
      <img src={upload.preview} alt="" className={`h-full w-full object-cover ${upload.error ? "opacity-40" : ""}`} />
      {upload.error ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2 text-center text-xs text-red-700">
          <TriangleAlert className="h-5 w-5" aria-hidden="true" />
          <span role="alert">{upload.error}</span>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 bg-white/85 p-1.5">
          <progress className="h-1.5 w-full" value={upload.progress} max={1} aria-label={`Envoi de ${upload.name}`} />
        </div>
      )}
    </div>
    {upload.error ? (
      <button
        type="button"
        onClick={onDismiss}
        className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-line-strong text-xs font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <X className="h-4 w-4" aria-hidden="true" />
        Retirer
      </button>
    ) : (
      <p className="truncate px-1 text-xs text-ink-subtle">{Math.round(upload.progress * 100)} %</p>
    )}
  </li>
);

/** Galerie d'un événement (équipe) : dépôt, ordre, couverture, texte alternatif, suppression. */
const EventGalleryManager = ({ eventId }: { eventId: number }) => {
  const media = useEventMedia(eventId);
  const actions = useEventMediaActions(eventId);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [error, setError] = useState("");
  const [toDelete, setToDelete] = useState<EventMedia | null>(null);
  const [editing, setEditing] = useState<{ media: EventMedia; index: number } | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const previews = useRef(new Set<string>());
  const list = media.data ?? [];
  const busy = actions.reorder.isPending || actions.remove.isPending;
  const sending = uploads.filter((u) => !u.error).length;
  const count = list.length + sending;
  const full = count >= MAX_IMAGES;

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const dismiss = (key: number) =>
    setUploads((all) => {
      const gone = all.find((x) => x.key === key);
      if (gone) {
        URL.revokeObjectURL(gone.preview);
        previews.current.delete(gone.preview);
      }
      return all.filter((x) => x.key !== key);
    });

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

  const onFiles = async (files: File[]) => {
    setError("");
    let used = count;
    for (const original of files) {
      if (used >= MAX_IMAGES) {
        setError(uploadErrorMessage("MEDIA_LIMIT", ""));
        break;
      }
      const prepared = await prepareForUpload(original, MAX_BYTES);
      if (!prepared.ok) {
        setError(`« ${original.name} » : ${prepared.message}`);
        continue;
      }
      used++;
      const key = Date.now() + Math.random();
      const preview = URL.createObjectURL(prepared.file);
      previews.current.add(preview);
      setUploads((u) => [...u, { key, name: original.name, preview, progress: 0, error: "" }]);
      try {
        await actions.upload.mutateAsync({
          file: prepared.file,
          onProgress: (ratio) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: ratio } : x))),
        });
        dismiss(key);
      } catch (e) {
        const message = uploadErrorMessage(getApiErrorCode(e), getApiErrorMessage(e, "Le téléversement a échoué."));
        setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: message } : x)));
        used--;
      }
    }
  };

  const drop = (to: number) => {
    if (dragFrom !== null) move(dragFrom, to);
    setDragFrom(null);
    setDragOver(null);
  };

  const analysing = list.some((m) => m.status === "quarantined");
  const empty = !media.isLoading && list.length === 0 && uploads.length === 0;

  return (
    <section
      id="photos"
      tabIndex={-1}
      aria-labelledby="evt-gallery"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-card focus-visible:outline-none sm:p-6"
      data-cy="gallery-manager"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line pb-2">
        <h2 id="evt-gallery" className="text-lg font-semibold text-ink">
          Galerie photos
        </h2>
        <p className="text-xs text-ink-subtle" data-cy="gallery-count">
          {list.length}/{MAX_IMAGES} images · JPEG, PNG, WebP · 10 Mo
        </p>
      </div>

      <ImageDropzone
        multiple
        disabled={full}
        onFiles={onFiles}
        onReject={setError}
        chooseLabel="Ajouter des photos"
        hint={full ? "Limite atteinte : supprimez une image pour en ajouter." : "La première image est la couverture de l'événement."}
      />

      <div aria-live="polite">
        {error && <Alert>{error}</Alert>}
        {media.isError && <Alert>La galerie n'a pas pu être chargée.</Alert>}
        {analysing && (
          <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Analyse de sécurité en cours : la liste se met à jour automatiquement.
          </p>
        )}
      </div>

      {media.isLoading ? (
        <p className="text-sm text-ink-muted">Chargement de la galerie…</p>
      ) : empty ? (
        <p className="text-sm text-ink-muted">Aucune photo : un visuel neutre sera affiché.</p>
      ) : (
        <ul className={GRID} aria-label="Photos de l'événement">
          {list.map((m, index) => (
            <GalleryTile
              key={m.id}
              media={m}
              index={index}
              total={list.length}
              busy={busy}
              dragOver={dragOver === index && dragFrom !== index}
              onMove={move}
              onEditAlt={() => setEditing({ media: m, index })}
              onDelete={() => setToDelete(m)}
              onDragStart={setDragFrom}
              onDragEnter={(i) => dragFrom !== null && setDragOver(i)}
              onDropOn={drop}
            />
          ))}
          {uploads.map((u) => (
            <UploadTile key={u.key} upload={u} onDismiss={() => dismiss(u.key)} />
          ))}
        </ul>
      )}

      {editing && (
        <GalleryAltModal
          key={editing.media.id}
          isOpen
          initialAlt={editing.media.alt ?? ""}
          position={editing.index + 1}
          onClose={() => setEditing(null)}
          onSave={async (alt) => {
            setError("");
            try {
              await actions.alt.mutateAsync({ id: editing.media.id, alt });
              setEditing(null);
            } catch (e) {
              setError(getApiErrorMessage(e, "Le texte alternatif n'a pas pu être enregistré."));
              setEditing(null);
            }
          }}
        />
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
