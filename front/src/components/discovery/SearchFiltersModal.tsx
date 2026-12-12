import { useId, useState } from "react";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import type { DiscoveryFilters, SearchCriteria } from "../../interfaces/Discovery";
import { useOrganizationSearch } from "../../services/hooks/use-discovery.service";
import { useDebounced } from "../../services/hooks/use-debounced";
import {
  AVAILABILITY_LABELS,
  DURATION_LABELS,
  PHASE_LABELS,
  PRACTICAL_LABELS,
  TIME_LABELS,
  URGENCY_LABELS,
} from "../../utils/search-criteria";

const inputClasses =
  "h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

/** Groupe de cases à cocher (boutons bascule), avec recherche locale quand la liste est longue. */
const MultiToggle = ({
  legend,
  options,
  selected,
  onChange,
  searchable = false,
}: {
  legend: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  searchable?: boolean;
}) => {
  const [filter, setFilter] = useState("");
  const id = useId();
  if (options.length === 0) return null;
  const needle = filter.trim().toLowerCase();
  const shown = (needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options).slice(0, 40);
  const toggle = (value: string) => onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-ink">{legend}</legend>
      {searchable && (
        <>
          <label htmlFor={id} className="sr-only">
            Filtrer la liste : {legend}
          </label>
          <input id={id} type="search" className={inputClasses} placeholder="Rechercher…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </>
      )}
      <div className="flex flex-wrap gap-1.5">
        {shown.map((option) => {
          const on = selected.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(option.value)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                on ? "border-brand-600 bg-brand-600 text-white" : "border-line-strong bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          );
        })}
        {shown.length === 0 && <p className="text-xs text-ink-subtle">Aucun résultat.</p>}
      </div>
    </fieldset>
  );
};

/** Efface les filtres avancés ; texte, lieu et période restent (filtres de la barre principale). */
function clearAdvanced(c: SearchCriteria): SearchCriteria {
  const keep: (keyof SearchCriteria)[] = ["mode", "sort", "q", "lat", "lng", "radius", "place", "bbox", "period", "from", "to"];
  const next: Record<string, unknown> = {};
  for (const key of keep) if (c[key] !== undefined) next[key] = c[key];
  return next as SearchCriteria;
}

const toOptions = (labels: Record<string, string>, skip: string[] = []) =>
  Object.entries(labels)
    .filter(([value]) => !skip.includes(value))
    .map(([value, label]) => ({ value, label }));

interface SearchFiltersModalProps {
  isOpen: boolean;
  criteria: SearchCriteria;
  filters: DiscoveryFilters | undefined;
  filtersLoading: boolean;
  categoryLabel: (name: string) => string;
  organizationName: (id: number) => string;
  onKnowOrganization: (id: number, name: string) => void;
  onApply: (next: SearchCriteria) => void;
  onClose: () => void;
}

/** Filtres avancés : brouillon local, appliqué d'un seul coup (« Afficher les résultats »). */
const SearchFiltersModal = ({ isOpen, criteria, filters, filtersLoading, categoryLabel, organizationName, onKnowOrganization, onApply, onClose }: SearchFiltersModalProps) => {
  const titleId = useId();
  const [draft, setDraft] = useState<SearchCriteria>(criteria);
  const [orgQuery, setOrgQuery] = useState("");
  const orgs = useOrganizationSearch(useDebounced(orgQuery.trim()));
  const set = (patch: Partial<SearchCriteria>) => setDraft((d) => ({ ...d, ...patch }));

  if (!isOpen) return null;
  const selectedOrgs = draft.organizations ?? [];
  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy={titleId} size="xl" flush>
      <ModalHeader titleId={titleId} title="Filtres" subtitle="Les critères se combinent : tous doivent être respectés." onClose={onClose} />
      <ModalBody className="flex flex-col gap-6">
        {filtersLoading && <p className="text-sm text-ink-muted">Chargement des filtres…</p>}
        <MultiToggle legend="Type d'événement" options={(filters?.types ?? []).map((v) => ({ value: v, label: v }))} selected={draft.types ?? []} onChange={(v) => set({ types: v })} />
        <MultiToggle legend="Domaine de l'association" options={(filters?.domains ?? []).map((v) => ({ value: v, label: v }))} selected={draft.domains ?? []} onChange={(v) => set({ domains: v })} />
        <MultiToggle
          legend="Catégorie de mission"
          options={(filters?.categories ?? []).map((c) => ({ value: c.name, label: c.label || categoryLabel(c.name) }))}
          selected={draft.categories ?? []}
          onChange={(v) => set({ categories: v })}
        />
        <MultiToggle legend="Compétence" searchable options={(filters?.skills ?? []).map((v) => ({ value: v, label: v }))} selected={draft.skills ?? []} onChange={(v) => set({ skills: v })} />

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">Association</legend>
          {selectedOrgs.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Associations choisies">
              {selectedOrgs.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed="true"
                    onClick={() => set({ organizations: selectedOrgs.filter((o) => o !== id) })}
                    className="rounded-full border border-brand-600 bg-brand-600 px-3 py-1 text-xs font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    {organizationName(id)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label htmlFor={`${titleId}-org`} className="sr-only">
            Rechercher une association
          </label>
          <input id={`${titleId}-org`} type="search" className={inputClasses} placeholder="Rechercher une association…" value={orgQuery} onChange={(e) => setOrgQuery(e.target.value)} />
          {orgQuery.trim().length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {(orgs.data ?? [])
                .filter((o) => !selectedOrgs.includes(o.id))
                .map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      aria-pressed="false"
                      onClick={() => {
                        onKnowOrganization(o.id, o.name);
                        set({ organizations: [...selectedOrgs, o.id] });
                      }}
                      className="rounded-full border border-line-strong bg-surface px-3 py-1 text-xs font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    >
                      {o.name}
                    </button>
                  </li>
                ))}
              {orgs.isFetched && (orgs.data ?? []).length === 0 && <li className="text-xs text-ink-subtle">Aucune association trouvée.</li>}
            </ul>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">Places</legend>
          <div className="flex flex-wrap gap-4">
            {toOptions(AVAILABILITY_LABELS).map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="radio"
                  name={`${titleId}-availability`}
                  checked={(draft.availability ?? "all") === o.value}
                  onChange={() => set({ availability: o.value === "all" ? undefined : (o.value as SearchCriteria["availability"]) })}
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>

        <MultiToggle legend="Durée de la mission" options={toOptions(DURATION_LABELS)} selected={draft.duration ?? []} onChange={(v) => set({ duration: v as SearchCriteria["duration"] })} />
        <MultiToggle legend="Horaires" options={toOptions(TIME_LABELS)} selected={draft.timeOfDay ?? []} onChange={(v) => set({ timeOfDay: v as SearchCriteria["timeOfDay"] })} />
        <MultiToggle legend="Phase de la mission" options={toOptions(PHASE_LABELS)} selected={draft.phase ?? []} onChange={(v) => set({ phase: v as SearchCriteria["phase"] })} />
        <MultiToggle legend="Urgence" options={toOptions(URGENCY_LABELS)} selected={draft.urgency ?? []} onChange={(v) => set({ urgency: v as SearchCriteria["urgency"] })} />
        <MultiToggle legend="Informations pratiques" options={toOptions(PRACTICAL_LABELS)} selected={draft.practical ?? []} onChange={(v) => set({ practical: v as SearchCriteria["practical"] })} />
      </ModalBody>
      <ModalFooter>
        <Button variant="ghost" onClick={() => setDraft(clearAdvanced(draft))}>
          Effacer les filtres
        </Button>
        <Button variant="secondary" fullWidth onClick={onClose}>
          Annuler
        </Button>
        <Button fullWidth onClick={() => onApply(draft)} data-cy="apply-filters">
          Afficher les résultats
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default SearchFiltersModal;
