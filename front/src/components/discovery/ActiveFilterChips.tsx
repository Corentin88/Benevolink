import { X } from "lucide-react";
import type { SearchCriteria } from "../../interfaces/Discovery";
import {
  AVAILABILITY_LABELS,
  DURATION_LABELS,
  PERIOD_LABELS,
  PHASE_LABELS,
  PRACTICAL_LABELS,
  TIME_LABELS,
  URGENCY_LABELS,
  filterEntries,
  type FilterEntry,
} from "../../utils/search-criteria";

interface ActiveFilterChipsProps {
  criteria: SearchCriteria;
  categoryLabel: (name: string) => string;
  organizationName: (id: number) => string;
  onRemove: (entry: FilterEntry) => void;
  onReset: () => void;
}

function labelOf(entry: FilterEntry, c: SearchCriteria, categoryLabel: (n: string) => string, orgName: (id: number) => string): string {
  const value = String(entry.value ?? "");
  switch (entry.key) {
    case "q":
      return `« ${c.q} »`;
    case "bbox":
      return "Zone de la carte";
    case "place":
      return `${c.place || "Position choisie"}${c.radius ? ` · ${c.radius} km` : ""}`;
    case "period":
      return c.period === "custom" ? `Du ${c.from ?? "…"} au ${c.to ?? "…"}` : (PERIOD_LABELS[c.period ?? ""] ?? "Période");
    case "availability":
      return AVAILABILITY_LABELS[c.availability ?? ""] ?? "Disponibilité";
    case "duration":
      return `Durée : ${DURATION_LABELS[value] ?? value}`;
    case "timeOfDay":
      return TIME_LABELS[value] ?? value;
    case "phase":
      return PHASE_LABELS[value] ?? value;
    case "urgency":
      return URGENCY_LABELS[value] ?? value;
    case "practical":
      return PRACTICAL_LABELS[value] ?? value;
    case "categories":
      return categoryLabel(value);
    case "organizations":
      return orgName(Number(value));
    default:
      return value;
  }
}

/** Puces des filtres actifs, supprimables une à une, avec « Réinitialiser ». */
const ActiveFilterChips = ({ criteria, categoryLabel, organizationName, onRemove, onReset }: ActiveFilterChipsProps) => {
  const entries = filterEntries(criteria);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-cy="active-filters">
      <ul className="flex flex-wrap gap-2" aria-label="Filtres actifs">
        {entries.map((entry) => {
          const label = labelOf(entry, criteria, categoryLabel, organizationName);
          return (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onRemove(entry)}
                aria-label={`Retirer le filtre : ${label}`}
                className="ds-motion inline-flex max-w-full items-center gap-1.5 rounded-full border border-brand-200 bg-brand-100 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <span className="truncate">{label}</span>
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={onReset}
        className="rounded text-xs font-medium text-ink-muted underline hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        Réinitialiser
      </button>
    </div>
  );
};

export default ActiveFilterChips;
