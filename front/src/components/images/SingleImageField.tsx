import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import ImageDropzone from "./ImageDropzone";
import { prepareForUpload } from "./prepare-upload";
import type { ImageAsset } from "../../interfaces/ImageAsset";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { uploadErrorMessage } from "../../utils/image-src";

type Shape = "round" | "square" | "wide";

const FRAME: Record<Shape, string> = {
  round: "h-24 w-24 rounded-full",
  square: "h-28 w-28 rounded-xl",
  wide: "aspect-[16/7] w-full max-w-md rounded-xl",
};

interface SingleImageFieldProps {
  title: string;
  shape: Shape;
  maxBytes: number;
  /** Image actuellement en service (URL complète) ; null = aucune */
  currentUrl: string | null;
  currentSrcSet?: string;
  currentAlt: string;
  /** Visuel affiché sans image (initiales, icône) */
  placeholder: ReactNode;
  /** Une image téléversée est en service ou en attente : « Supprimer » proposé */
  canRemove: boolean;
  /** Une nouvelle image attend le verdict de l'analyse de sécurité */
  analysing: boolean;
  onUpload: (file: File, onProgress: (ratio: number) => void) => Promise<ImageAsset>;
  onRemove: () => Promise<void>;
  removeTitle: string;
  removeMessage: string;
  description?: ReactNode;
  disabled?: boolean;
  dataCy?: string;
  /** Libellé du bouton quand aucune image n'est en service */
  chooseLabel?: string;
  /** Libellé du bouton quand une image est en service */
  replaceLabel?: string;
  /** Contenu complémentaire (ancienne image par URL, etc.) */
  extra?: ReactNode;
}

/**
 * Champ « une seule image » (logo, couverture, avatar) : aperçu local immédiat, progression,
 * contrôle local avant envoi, états annoncés (envoi, analyse, refus), suppression confirmée.
 */
const SingleImageField = ({
  title,
  shape,
  maxBytes,
  currentUrl,
  currentSrcSet,
  currentAlt,
  placeholder,
  canRemove,
  analysing,
  onUpload,
  onRemove,
  removeTitle,
  removeMessage,
  description,
  disabled = false,
  dataCy,
  extra,
  chooseLabel = "Choisir une image",
  replaceLabel = "Remplacer",
}: SingleImageFieldProps) => {
  const [phase, setPhase] = useState<"idle" | "preparing" | "uploading">("idle");
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const previewRef = useRef<string | null>(null);

  const setPreviewUrl = (url: string | null) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = url;
    setPreview(url);
  };
  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  // Une fois le verdict rendu, l'aperçu local laisse place à l'image du serveur
  const waiting = useRef(false);
  useEffect(() => {
    if (analysing) {
      waiting.current = true;
    } else if (waiting.current && phase === "idle") {
      waiting.current = false;
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
      setPreview(null);
    }
  }, [analysing, phase]);

  const busy = phase !== "idle";

  const receive = async (files: File[]) => {
    const original = files[0];
    if (!original) return;
    setError("");
    setNotice("");
    setPhase("preparing");
    const prepared = await prepareForUpload(original, maxBytes);
    if (!prepared.ok) {
      setError(prepared.message);
      setPhase("idle");
      return;
    }
    setPreviewUrl(URL.createObjectURL(prepared.file));
    setProgress(0);
    setPhase("uploading");
    try {
      const result = await onUpload(prepared.file, setProgress);
      if (result.status === "available") {
        setNotice("Image enregistrée et en service.");
        setPreviewUrl(null);
      } else if (result.status === "quarantined") {
        setNotice("Analyse de sécurité en cours : l'image actuelle reste affichée jusqu'au résultat.");
      } else {
        setError("Cette image a été refusée par l'analyse de sécurité. Choisissez un autre fichier.");
        setPreviewUrl(null);
      }
    } catch (e) {
      setError(uploadErrorMessage(getApiErrorCode(e), getApiErrorMessage(e, "L'envoi a échoué. Réessayez.")));
      setPreviewUrl(null);
    } finally {
      setPhase("idle");
    }
  };

  const shown = preview ?? currentUrl;
  return (
    <div className="flex flex-col gap-3" data-cy={dataCy}>
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description && <p className="text-xs text-ink-subtle">{description}</p>}
      </div>

      <ImageDropzone
        onFiles={receive}
        onReject={setError}
        disabled={disabled || busy}
        chooseLabel={shown ? replaceLabel : chooseLabel}
        hint={`JPEG, PNG ou WebP · ${Math.round(maxBytes / 1024 / 1024)} Mo maximum`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-brand-50 ring-1 ring-line ${FRAME[shape]}`}>
            {shown ? (
              <img
                src={shown}
                srcSet={preview ? undefined : currentSrcSet}
                sizes={shape === "wide" ? "(min-width: 640px) 448px, 100vw" : "112px"}
                alt={currentAlt}
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              placeholder
            )}
            {phase === "uploading" && (
              <div className="absolute inset-x-0 bottom-0 bg-white/80 p-1">
                <progress className="h-1.5 w-full" value={progress} max={1} aria-label={`Envoi : ${title.toLowerCase()}`} />
              </div>
            )}
          </div>
          {canRemove && (
            <Button
              size="sm"
              variant="danger-soft"
              className="min-h-10"
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              disabled={disabled || busy}
              onClick={() => setConfirm(true)}
            >
              Supprimer
            </Button>
          )}
        </div>
      </ImageDropzone>

      <div aria-live="polite" className="flex flex-col gap-2">
        {phase === "preparing" && <p className="text-xs text-ink-muted">Préparation de l'image…</p>}
        {phase === "uploading" && <p className="text-xs text-ink-muted">Envoi en cours : {Math.round(progress * 100)} %</p>}
        {phase === "idle" && analysing && (
          <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted" data-cy="image-analysing">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Analyse de sécurité en cours : la nouvelle image sera mise en service automatiquement.
          </p>
        )}
        {notice && !analysing && <p className="text-xs text-brand-700">{notice}</p>}
      </div>
      {error && <Alert>{error}</Alert>}
      {extra}

      <ConfirmDialog
        isOpen={confirm}
        title={removeTitle}
        message={removeMessage}
        confirmLabel="Supprimer"
        tone="danger"
        loading={removing}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setRemoving(true);
          setError("");
          try {
            await onRemove();
            setNotice("");
          } catch (e) {
            setError(getApiErrorMessage(e, "La suppression a échoué."));
          } finally {
            setRemoving(false);
            setConfirm(false);
          }
        }}
      />
    </div>
  );
};

export default SingleImageField;
