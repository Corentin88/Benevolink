import { useId, useRef, useState, type ReactNode } from "react";
import { Camera, ImagePlus } from "lucide-react";
import Button from "../ui/Button";
import { IMAGE_TYPES } from "../../utils/image-src";
import { ACCEPT } from "./prepare-upload";
import { useTouchDevice } from "./useTouchDevice";

interface ImageDropzoneProps {
  /** Fichiers d'un format accepté (les autres sont signalés par `onReject`) */
  onFiles: (files: File[]) => void;
  onReject?: (message: string) => void;
  multiple?: boolean;
  disabled?: boolean;
  /** Contenu affiché dans la zone (aperçu, texte d'aide) */
  children?: ReactNode;
  chooseLabel?: string;
  /** Aide en dessous des boutons (formats, poids) */
  hint?: ReactNode;
  className?: string;
}

/**
 * Zone d'envoi d'images : glisser-déposer (ordinateur), bouton « Choisir » (clavier, tactile) et
 * « Prendre une photo » sur appareil tactile. Seul le format est contrôlé ici ; poids et lecture
 * de l'image sont contrôlés avant l'envoi par `prepareForUpload`.
 */
const ImageDropzone = ({
  onFiles,
  onReject,
  multiple = false,
  disabled = false,
  children,
  chooseLabel = "Choisir",
  hint,
  className = "",
}: ImageDropzoneProps) => {
  const touch = useTouchDevice();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [over, setOver] = useState(false);

  const receive = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const all = Array.from(list);
    const ok = all.filter((f) => (IMAGE_TYPES as readonly string[]).includes(f.type));
    if (ok.length < all.length) onReject?.("Format non accepté : choisissez une image JPEG, PNG ou WebP.");
    if (ok.length > 0) onFiles(multiple ? ok : ok.slice(0, 1));
  };

  return (
    <div
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) receive(e.dataTransfer.files);
      }}
      className={`ds-motion flex flex-col gap-3 rounded-xl border-2 border-dashed p-3 ${
        over ? "border-brand-500 bg-brand-50" : "border-line-strong bg-surface"
      } ${className}`}
    >
      {children}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="min-h-10"
          icon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
          disabled={disabled}
          aria-describedby={hint ? hintId : undefined}
          onClick={() => fileRef.current?.click()}
        >
          {chooseLabel}
        </Button>
        {touch && (
          <Button
            size="sm"
            variant="secondary"
            className="min-h-10"
            icon={<Camera className="h-4 w-4" aria-hidden="true" />}
            disabled={disabled}
            onClick={() => cameraRef.current?.click()}
          >
            Prendre une photo
          </Button>
        )}
        <span className="hidden text-xs text-ink-subtle sm:inline">ou glissez-déposez ici</span>
      </div>
      {hint && (
        <p id={hintId} className="text-xs text-ink-subtle">
          {hint}
        </p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        multiple={multiple}
        tabIndex={-1}
        className="sr-only"
        aria-hidden="true"
        disabled={disabled}
        onChange={(e) => {
          receive(e.target.files);
          e.target.value = "";
        }}
      />
      {touch && (
        <input
          ref={cameraRef}
          type="file"
          accept={ACCEPT}
          capture="environment"
          tabIndex={-1}
          className="sr-only"
          aria-hidden="true"
          disabled={disabled}
          onChange={(e) => {
            receive(e.target.files);
            e.target.value = "";
          }}
        />
      )}
    </div>
  );
};

export default ImageDropzone;
