import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import ImageDropzone from "./ImageDropzone";
import { prepareForUpload } from "./prepare-upload";
import type { PendingImage } from "../../utils/pending-images";

type Shape = "square" | "wide";

const FRAME: Record<Shape, string> = {
  square: "h-28 w-28 rounded-xl",
  wide: "aspect-[16/7] w-full max-w-md rounded-xl",
};

interface PendingImageFieldProps {
  title: string;
  description?: ReactNode;
  shape: Shape;
  maxBytes: number;
  value: PendingImage | null;
  onChange: (value: PendingImage | null) => void;
  placeholder: ReactNode;
  disabled?: boolean;
  dataCy?: string;
}

/**
 * Image choisie avant la création (logo, couverture) : aperçu local immédiat, remplacement et
 * retrait sans aucun envoi. L'envoi a lieu après la création de l'association.
 */
const PendingImageField = ({ title, description, shape, maxBytes, value, onChange, placeholder, disabled = false, dataCy }: PendingImageFieldProps) => {
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  // Aperçu courant révoqué au démontage (abandon du formulaire)
  const current = useRef<string | null>(null);
  useEffect(() => {
    current.current = value?.preview ?? null;
  }, [value]);
  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
    },
    [],
  );

  const replace = (next: PendingImage | null) => {
    if (value) URL.revokeObjectURL(value.preview);
    onChange(next);
  };

  const receive = async (files: File[]) => {
    const original = files[0];
    if (!original) return;
    setError("");
    setPreparing(true);
    const prepared = await prepareForUpload(original, maxBytes);
    setPreparing(false);
    if (!prepared.ok) {
      setError(prepared.message);
      return;
    }
    replace({ key: `${Date.now()}-${original.name}`, file: prepared.file, preview: URL.createObjectURL(prepared.file), alt: "" });
  };

  return (
    <div className="flex flex-col gap-3" data-cy={dataCy}>
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description && <p className="text-xs text-ink-subtle">{description}</p>}
      </div>
      <ImageDropzone
        onFiles={receive}
        onReject={setError}
        disabled={disabled || preparing}
        chooseLabel={value ? "Remplacer" : "Choisir une image"}
        hint={`JPEG, PNG ou WebP · ${Math.round(maxBytes / 1024 / 1024)} Mo maximum`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-brand-50 ring-1 ring-line ${FRAME[shape]}`}>
            {value ? <img src={value.preview} alt={`Aperçu : ${title.toLowerCase()}`} className="h-full w-full object-cover" /> : placeholder}
          </div>
          {value && (
            <Button
              size="sm"
              variant="danger-soft"
              className="min-h-10"
              icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              disabled={disabled}
              onClick={() => replace(null)}
            >
              Retirer
            </Button>
          )}
        </div>
      </ImageDropzone>
      <div aria-live="polite">
        {preparing && <p className="text-xs text-ink-muted">Préparation de l'image…</p>}
        {value && !preparing && <p className="text-xs text-ink-muted">Image prête : elle sera envoyée à la création.</p>}
      </div>
      {error && <Alert>{error}</Alert>}
    </div>
  );
};

export default PendingImageField;
