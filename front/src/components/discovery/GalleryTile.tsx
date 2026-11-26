import { useEffect, useState, type DragEvent } from "react";
import { ChevronLeft, ChevronRight, Loader2, Pencil, Star, Trash2, TriangleAlert } from "lucide-react";
import Badge from "../ui/Badge";
import { api } from "../../services/utils/axios-client";
import type { EventMedia } from "../../interfaces/Discovery";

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

const ICON_BUTTON =
  "ds-motion inline-flex h-10 min-w-10 flex-1 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40";
const OVERLAY_BUTTON =
  "ds-motion inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-ink-muted shadow-card hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-40";

interface GalleryTileProps {
  media: EventMedia;
  index: number;
  total: number;
  busy: boolean;
  dragOver: boolean;
  onMove: (from: number, to: number) => void;
  onEditAlt: () => void;
  onDelete: () => void;
  onDragStart: (index: number) => void;
  onDragEnter: (index: number) => void;
  onDropOn: (index: number) => void;
}

/** Vignette d'une image de la galerie : couverture, ordre (glisser ou ← →), texte alternatif, suppression. */
const GalleryTile = ({ media, index, total, busy, dragOver, onMove, onEditAlt, onDelete, onDragStart, onDragEnter, onDropOn }: GalleryTileProps) => {
  const url = useThumbnail(media);
  const status = media.status ?? "available";
  const refused = status === "rejected" || status === "infected";
  const label = media.alt || `Image ${index + 1}`;
  const handleDragOver = (e: DragEvent) => e.preventDefault();

  return (
    <li
      draggable={!busy}
      onDragStart={() => onDragStart(index)}
      onDragEnter={() => onDragEnter(index)}
      onDragOver={handleDragOver}
      onDrop={() => onDropOn(index)}
      className={`flex min-w-0 flex-col gap-1.5 rounded-xl border bg-surface p-1.5 ${dragOver ? "border-brand-500 ring-2 ring-brand-500/30" : "border-line"}`}
      data-cy="gallery-item"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-gray-100">
        {url ? (
          <img src={url} alt={label} className="h-full w-full object-cover" draggable={false} />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-ink-muted">
            {status === "quarantined" ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>Analyse de sécurité en cours</span>
              </>
            ) : refused ? (
              <>
                <TriangleAlert className="h-5 w-5 text-red-600" aria-hidden="true" />
                <span role="alert" className="text-red-700">
                  {status === "infected" ? "Refusée par l'analyse de sécurité" : "Image refusée"}
                </span>
              </>
            ) : (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            )}
          </div>
        )}
        {status === "available" &&
          (index === 0 ? (
            <span className="absolute left-1.5 top-1.5">
              <Badge tone="brand">
                <Star className="mr-1 h-3 w-3" aria-hidden="true" />
                Couverture
              </Badge>
            </span>
          ) : (
            <button
              type="button"
              className={`${OVERLAY_BUTTON} absolute left-1 top-1`}
              disabled={busy}
              onClick={() => onMove(index, 0)}
              aria-label={`Définir l'image ${index + 1} comme couverture`}
              title="Définir comme couverture"
            >
              <Star className="h-4 w-4" aria-hidden="true" />
            </button>
          ))}
        <button
          type="button"
          className={`${OVERLAY_BUTTON} absolute right-1 top-1 hover:text-red-700`}
          disabled={busy}
          onClick={onDelete}
          aria-label={refused ? `Retirer l'image ${index + 1}` : `Supprimer l'image ${index + 1}`}
          title={refused ? "Retirer" : "Supprimer"}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex gap-1">
        <button
          type="button"
          className={ICON_BUTTON}
          disabled={busy || index === 0}
          onClick={() => onMove(index, index - 1)}
          aria-label={`Déplacer l'image ${index + 1} vers le début`}
          title="Avancer"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          disabled={status !== "available"}
          onClick={onEditAlt}
          aria-label={`Modifier le texte alternatif de l'image ${index + 1}`}
          title="Texte alternatif"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          disabled={busy || index === total - 1}
          onClick={() => onMove(index, index + 1)}
          aria-label={`Déplacer l'image ${index + 1} vers la fin`}
          title="Reculer"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
};

export default GalleryTile;
