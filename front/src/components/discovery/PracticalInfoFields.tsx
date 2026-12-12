import { useId } from "react";
import type { PracticalInfo } from "../../interfaces/Discovery";
import { PRACTICAL_FLAGS, PRACTICAL_FLAG_LABELS } from "../../utils/practical-info";

const fieldClasses =
  "w-full bg-surface border border-line-strong rounded-xl p-2.5 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30";

/** Informations pratiques facultatives : cases à cocher, tenue, âge minimum. Rien n'est obligatoire. */
const PracticalInfoFields = ({ value, onChange, legend = "Informations pratiques (facultatif)" }: { value: PracticalInfo; onChange: (next: PracticalInfo) => void; legend?: string }) => {
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-ink">{legend}</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {PRACTICAL_FLAGS.map((flag) => (
          <label key={flag} className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={value[flag] === true}
              onChange={(e) => onChange({ ...value, [flag]: e.target.checked || undefined })}
            />
            {PRACTICAL_FLAG_LABELS[flag]}
          </label>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_9rem]">
        <label htmlFor={`${id}-dress`} className="text-sm text-ink">
          Tenue conseillée
          <input id={`${id}-dress`} className={`${fieldClasses} mt-1`} maxLength={120} placeholder="Ex : vêtements de pluie, chaussures fermées" value={value.dressCode ?? ""} onChange={(e) => onChange({ ...value, dressCode: e.target.value || undefined })} />
        </label>
        <label htmlFor={`${id}-age`} className="text-sm text-ink">
          Âge minimum
          <input
            id={`${id}-age`}
            type="number"
            min={1}
            max={99}
            className={`${fieldClasses} mt-1`}
            value={value.minAge ?? ""}
            onChange={(e) => onChange({ ...value, minAge: e.target.value ? Number(e.target.value) : undefined })}
          />
        </label>
      </div>
    </fieldset>
  );
};

export default PracticalInfoFields;
