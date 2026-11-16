import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { AccountApi } from "../../services/api/Account.api";

const MAX_SKILLS = 10;

/**
 * Compétences recherchées d'une tâche : uniquement des compétences publiées du catalogue
 * Bénévolink (recherche serveur), jamais une saisie libre. Indicatives pour les candidats.
 */
const SkillPicker = ({
  value,
  onChange,
  fieldClassName,
}: {
  value: string[];
  onChange: (skills: string[]) => void;
  fieldClassName: string;
}) => {
  const id = useId();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");

  // Recherche différée : une requête après une courte pause de saisie
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);

  const { data: suggestions = [], isFetching, isError } = useQuery({
    queryKey: ["skillCatalog", query],
    queryFn: () => AccountApi.searchSkills(query),
    enabled: query.length > 0,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const available = suggestions.filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()));
  const full = value.length >= MAX_SKILLS;

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Compétences sélectionnées">
          {value.map((skill) => (
            <li key={skill}>
              <button
                type="button"
                onClick={() => onChange(value.filter((s) => s !== skill))}
                className="ds-motion inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full border bg-brand-100 text-brand-700 border-brand-200 hover:bg-brand-50"
                aria-label={`Retirer ${skill}`}
              >
                {skill}
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor={`${id}-q`} className="sr-only">
        Rechercher une compétence du catalogue
      </label>
      <input
        id={`${id}-q`}
        className={fieldClassName}
        placeholder={full ? `${MAX_SKILLS} compétences maximum` : "Rechercher dans le catalogue (ex. premiers secours)"}
        value={input}
        disabled={full}
        onChange={(e) => setInput(e.target.value)}
      />
      {query.length > 0 && !full && (
        <div className="flex flex-wrap gap-1.5" aria-live="polite">
          {isError ? (
            <span className="text-xs text-red-700">Catalogue indisponible, réessayez.</span>
          ) : isFetching ? (
            <span className="text-xs text-ink-subtle">Recherche…</span>
          ) : available.length === 0 ? (
            <span className="text-xs text-ink-subtle">
              Aucune compétence publiée ne correspond. Seules les compétences validées du catalogue peuvent être demandées.
            </span>
          ) : (
            available.map((skill) => (
              <button
                key={skill}
                type="button"
                onClick={() => {
                  onChange([...value, skill]);
                  setInput("");
                }}
                className="ds-motion inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full border bg-surface text-ink-muted border-line-strong hover:text-ink"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                {skill}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default SkillPicker;
