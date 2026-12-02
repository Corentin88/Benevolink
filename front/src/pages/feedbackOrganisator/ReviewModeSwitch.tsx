import type { Mode } from "./useReviewBoard";

const MODES = [
  ["individual", "Évaluation individuelle", "Notes et commentaire par bénévole"],
  ["collective", "Évaluation collective", "Notes communes pour un groupe"],
] as const;

/** Choix du parcours : saisie individuelle ou notes communes pour un groupe. */
export default function ReviewModeSwitch({ mode, disabled, onChange }: { mode: Mode; disabled: boolean; onChange: (mode: Mode) => void }) {
  return (
    <div role="group" aria-label="Mode d'évaluation" className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-white p-1" data-cy="review-mode">
      {MODES.map(([value, label, hint]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          disabled={disabled}
          onClick={() => onChange(value)}
          className={`rounded-xl px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            mode === value ? "bg-brand-600 text-white" : "text-ink hover:bg-surface-muted"
          }`}
        >
          <span className="block text-sm font-semibold">{label}</span>
          <span className={`block text-xs ${mode === value ? "text-white/90" : "text-ink-muted"}`}>{hint}</span>
        </button>
      ))}
    </div>
  );
}
