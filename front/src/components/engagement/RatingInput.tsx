import { useId } from "react";

interface RatingInputProps {
  label: string;
  value: number | undefined;
  onChange: (value: number) => void;
  disabled?: boolean;
}

/**
 * Note entière de 1 à 5. Boutons radio natifs dans un fieldset : flèches du clavier, Tab et
 * lecteurs d'écran fonctionnent sans script (« 3 sur 5 », groupe nommé par la légende).
 */
const RatingInput = ({ label, value, onChange, disabled = false }: RatingInputProps) => {
  const name = useId();
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-2" disabled={disabled}>
      <legend className="float-left text-sm text-ink-muted mr-3">{label}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="relative">
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              className="peer sr-only"
              aria-label={`${n} sur 5`}
            />
            <span
              aria-hidden="true"
              className={`flex w-9 h-9 items-center justify-center rounded-lg text-sm font-medium border cursor-pointer transition-colors ds-motion peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-1 peer-disabled:cursor-not-allowed peer-disabled:opacity-60 ${
                value !== undefined && n <= value
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-surface text-ink-subtle border-line-strong hover:border-brand-400"
              }`}
            >
              {n}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
};

export default RatingInput;
