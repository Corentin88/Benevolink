import { useId, useState } from "react";
import Button from "../ui/Button";
import {
  DEFAULT_A11Y,
  applyA11y,
  isDefaultA11y,
  loadA11y,
  saveA11y,
  type A11yPreferences,
  type TextSize,
} from "../../utils/a11y-preferences";

const TEXT_SIZES: { value: TextSize; label: string }[] = [
  { value: "normal", label: "Normale" },
  { value: "large", label: "Grande (112 %)" },
  { value: "xlarge", label: "Très grande (125 %)" },
];

const TOGGLES: { key: "contrast" | "reduceMotion" | "spacing" | "readable"; label: string; hint: string }[] = [
  { key: "contrast", label: "Contraste renforcé", hint: "Textes secondaires, contours et focus plus foncés." },
  { key: "reduceMotion", label: "Réduire les animations", hint: "Coupe animations et transitions, même si le système ne le demande pas." },
  { key: "spacing", label: "Espacements augmentés", hint: "Interlignage et espacement des lettres et des mots plus grands." },
  { key: "readable", label: "Lecture facilitée", hint: "Police sans empattement et liens toujours soulignés." },
];

/**
 * Réglages d'affichage, appliqués immédiatement et conservés dans ce navigateur (sans compte).
 * Formulaire natif : groupe de boutons radio pour la taille, cases à cocher pour le reste.
 */
export default function AccessibilityPreferences() {
  const [prefs, setPrefs] = useState<A11yPreferences>(() => loadA11y());
  const [message, setMessage] = useState("");
  const sizeName = useId();

  const update = (next: A11yPreferences) => {
    setPrefs(next);
    applyA11y(next);
    saveA11y(next);
    setMessage("Préférence appliquée et enregistrée dans ce navigateur.");
  };

  return (
    <div className="space-y-5" data-cy="a11y-preferences">
      <fieldset>
        <legend className="text-sm font-medium text-ink mb-2">Taille du texte</legend>
        <div className="flex flex-wrap gap-2">
          {TEXT_SIZES.map((s) => (
            <label
              key={s.value}
              className="flex cursor-pointer items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500"
            >
              <input
                type="radio"
                name={sizeName}
                value={s.value}
                checked={prefs.textSize === s.value}
                onChange={() => update({ ...prefs, textSize: s.value })}
                className="radio radio-sm radio-success"
              />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-ink mb-2">Affichage</legend>
        {TOGGLES.map((t) => (
          <label key={t.key} className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={prefs[t.key]}
              onChange={(e) => update({ ...prefs, [t.key]: e.target.checked })}
              className="checkbox checkbox-sm checkbox-success mt-0.5"
              data-cy={`a11y-${t.key}`}
            />
            <span>
              <span className="block text-sm font-medium text-ink">{t.label}</span>
              <span className="block text-xs text-ink-muted">{t.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" disabled={isDefaultA11y(prefs)} onClick={() => update({ ...DEFAULT_A11Y })}>
          Rétablir l'affichage par défaut
        </Button>
        <p role="status" className="text-xs text-ink-muted">
          {message}
        </p>
      </div>
    </div>
  );
}
