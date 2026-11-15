interface FilterOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

interface FilterChipsProps<T extends string> {
  options: FilterOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}

/**
 * Groupe de filtres exclusifs (style « pastilles » de Feedback).
 * Boutons natifs avec aria-pressed : utilisables au clavier sans script supplémentaire.
 */
const FilterChips = <T extends string>({ options, value, onChange, label }: FilterChipsProps<T>) => (
  <div role="group" aria-label={label} className="flex flex-wrap gap-2">
    {options.map((option) => {
      const active = option.value === value;
      return (
        <button
          key={option.value}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(option.value)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            active
              ? "bg-brand-600 text-white border-brand-600"
              : "bg-surface text-ink-muted border-line-strong hover:border-gray-400 hover:text-ink"
          }`}
        >
          {option.label}
          {option.count !== undefined && (
            <span className={active ? "text-white/80" : "text-ink-subtle"}>{option.count}</span>
          )}
        </button>
      );
    })}
  </div>
);

export default FilterChips;
