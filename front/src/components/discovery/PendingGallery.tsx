import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Star, X } from "lucide-react";
import Alert from "../ui/Alert";
import ImageDropzone from "../images/ImageDropzone";
import { prepareForUpload } from "../images/prepare-upload";
import {
  ALT_MAX,
  GALLERY_MAX,
  GALLERY_MAX_BYTES,
  makeCover,
  moveItem,
  type PendingImage,
} from "../../utils/pending-images";

const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
const iconButton =
  "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-muted hover:text-ink disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

interface PendingGalleryProps {
  value: PendingImage[];
  onChange: (value: PendingImage[]) => void;
  disabled?: boolean;
}

/**
 * Galerie préparée pendant la création d'un événement : sélection multiple, aperçus, couverture
 * (première image), réorganisation, textes alternatifs. Rien n'est envoyé avant l'enregistrement
 * du brouillon ; les aperçus locaux sont libérés au retrait et à l'abandon de la page.
 */
const PendingGallery = ({ value, onChange, disabled = false }: PendingGalleryProps) => {
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const full = value.length >= GALLERY_MAX;

  const onFiles = async (files: File[]) => {
    setError("");
    setPreparing(true);
    const added: PendingImage[] = [];
    const messages: string[] = [];
    for (const original of files) {
      if (latest.current.length + added.length >= GALLERY_MAX) {
        messages.push(`${GALLERY_MAX} photos au maximum.`);
        break;
      }
      const prepared = await prepareForUpload(original, GALLERY_MAX_BYTES);
      if (!prepared.ok) {
        messages.push(`« ${original.name} » : ${prepared.message}`);
        continue;
      }
      added.push({
        key: `${Date.now()}-${Math.random()}`,
        file: prepared.file,
        preview: URL.createObjectURL(prepared.file),
        alt: "",
      });
    }
    setPreparing(false);
    if (messages.length) setError(messages.join(" "));
    if (added.length) onChange([...latest.current, ...added]);
  };

  const remove = (key: string) => {
    const gone = value.find((p) => p.key === key);
    if (gone) URL.revokeObjectURL(gone.preview);
    onChange(value.filter((p) => p.key !== key));
  };

  const setAlt = (key: string, alt: string) => onChange(value.map((p) => (p.key === key ? { ...p, alt } : p)));

  return (
    <section
      id="photos"
      aria-labelledby="evt-gallery"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-6"
      data-cy="gallery-pending"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line pb-2">
        <h2 id="evt-gallery" className="text-lg font-semibold text-ink">
          Galerie photos
        </h2>
        <p className="text-xs text-ink-subtle" data-cy="gallery-count">
          {value.length}/{GALLERY_MAX} images · JPEG, PNG, WebP · 10 Mo
        </p>
      </div>

      <ImageDropzone
        multiple
        disabled={disabled || full || preparing}
        onFiles={onFiles}
        onReject={setError}
        chooseLabel="Ajouter des photos"
        hint={
          full
            ? "Limite atteinte : retirez une image pour en ajouter."
            : "La première image est la couverture. Les photos sont envoyées à l'enregistrement du brouillon."
        }
      />

      <div aria-live="polite">
        {preparing && <p className="text-xs text-ink-muted">Préparation des images…</p>}
        {error && <Alert>{error}</Alert>}
      </div>

      {value.length === 0 ? (
        <p className="text-sm text-ink-muted">Aucune photo : un visuel neutre sera affiché.</p>
      ) : (
        <ul className={GRID} aria-label="Photos choisies">
          {value.map((item, index) => (
            <li key={item.key} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-1.5" data-cy="gallery-pending-item">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-gray-100">
                <img src={item.preview} alt={item.alt || `Photo ${index + 1}`} className="h-full w-full object-cover" />
                {index === 0 && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-semibold text-white">
                    Couverture
                  </span>
                )}
              </div>
              <label className="sr-only" htmlFor={`alt-${item.key}`}>
                Texte alternatif de la photo {index + 1}
              </label>
              <input
                id={`alt-${item.key}`}
                value={item.alt}
                maxLength={ALT_MAX}
                disabled={disabled}
                placeholder="Décrire l'image (facultatif)"
                onChange={(e) => setAlt(item.key, e.target.value)}
                className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-xs focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
              <div className="flex items-center gap-1">
                <button type="button" className={iconButton} disabled={disabled || index === 0} onClick={() => onChange(moveItem(value, index, index - 1))} aria-label={`Déplacer la photo ${index + 1} vers la gauche`}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" className={iconButton} disabled={disabled || index === value.length - 1} onClick={() => onChange(moveItem(value, index, index + 1))} aria-label={`Déplacer la photo ${index + 1} vers la droite`}>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" className={iconButton} disabled={disabled || index === 0} onClick={() => onChange(makeCover(value, index))} aria-label={`Choisir la photo ${index + 1} comme couverture`} title="Choisir comme couverture">
                  <Star className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" className={`${iconButton} ml-auto`} disabled={disabled} onClick={() => remove(item.key)} aria-label={`Retirer la photo ${index + 1}`}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default PendingGallery;
