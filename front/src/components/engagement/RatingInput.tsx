import { useId } from "react";
import { Check } from "lucide-react";
import { RATING_LABELS } from "../../utils/review-board";

interface RatingInputProps {
  label: string;
  value: number | undefined;
  onChange: (value: number) => void;
  disabled?: boolean;
}

/**
 * Note entière de 1 à 5. Boutons radio natifs dans un fieldset : flèches du clavier, Tab et
 * lecteurs d'écran fonctionnent sans script (« 3 sur 5, Correct », groupe nommé par la légende).
 * La valeur choisie se distingue sans la couleur : coche, contour épais et libellé écrit
 * (« 4/5 · Bien ») ; les valeurs inférieures sont seulement teintées, jamais pleines.
 */
const RatingInput = ({ label, value, onChange, disabled = false }: RatingInputProps) => {
  const name = useId();
  const statusId = useId();
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-2" disabled={disabled} aria-describedby={statusId}>
      <legend className="float-left text-sm text-ink-muted mr-3">{label}</legend>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => {
            const selected = value === n;
            const below = value !== undefined && n < value;
            return (
              <label key={n} className="relative">
                <input
                  type="radio"
                  name={name}
                  value={n}
                  checked={selected}
                  onChange={() => onChange(n)}
                  className="peer sr-only"
                  aria-label={`${n} sur 5, ${RATING_LABELS[n]}`}
                />
                <span
                  aria-hidden="true"
                  title={RATING_LABELS[n]}
                  className={`relative flex w-9 h-9 items-center justify-center rounded-lg text-sm border cursor-pointer transition-colors ds-motion peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-1 peer-disabled:cursor-not-allowed peer-disabled:opacity-60 ${
                    selected
                      ? "bg-brand-600 text-white border-2 border-brand-800 font-bold"
                      : below
                        ? "bg-brand-100 text-brand-800 border-brand-200 font-medium"
                        : "bg-surface text-ink-muted border-line-strong font-medium hover:border-brand-400"
                  }`}
                >
                  {n}
                  {selected && (
                    <Check className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full bg-white p-0.5 text-brand-700 ring-1 ring-brand-600" />
                  )}
                </span>
              </label>
            );
          })}
        </div>
        <span id={statusId} className="min-w-24 text-xs font-medium text-ink" data-cy="rating-value">
          {value === undefined ? <span className="font-normal text-ink-subtle">Non noté</span> : `${value}/5 · ${RATING_LABELS[value]}`}
        </span>
      </div>
    </fieldset>
  );
};

export default RatingInput;
