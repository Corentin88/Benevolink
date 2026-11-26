import { Suspense, lazy, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router";
import { Bookmark, BookmarkCheck, Columns2, List, Map as MapIcon, SlidersHorizontal } from "lucide-react";
import ActiveFilterChips from "../../components/discovery/ActiveFilterChips";
import EventCard from "../../components/discovery/EventCard";
import MissionCard from "../../components/discovery/MissionCard";
import PlaceField, { type PlaceValue } from "../../components/discovery/PlaceField";
import SaveSearchModal from "../../components/discovery/SaveSearchModal";
import SearchBox from "../../components/discovery/SearchBox";
import SearchFiltersModal from "../../components/discovery/SearchFiltersModal";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { DiscoveryApi } from "../../services/api/Discovery.api";
import { useDiscoverySearch } from "../../services/hooks/use-discovery.service";
import { useDiscoveryFilters, useDiscoveryPreferences, useMapHome, useSavedSearchActions, useSavedSearches } from "../../services/hooks/use-personal-space.service";
import { useCategoryLabel } from "../../services/hooks/use-mission-category.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { useAuthStore } from "../../store/auth.store";
import type { EventCardData, MissionCardData, PeriodKey, SearchCriteria, SortKey } from "../../interfaces/Discovery";
import {
  SORT_LABELS,
  applyParams,
  countFilters,
  criteriaToSaved,
  parseCriteria,
  patchCriteria,
  removeFilter,
  resetFilters,
  serializeCriteria,
  stripForStorage,
} from "../../utils/search-criteria";
import { safeLocalStorage } from "../../utils/search-history";

// La carte (MapLibre) n'est chargée qu'à la demande
const DiscoveryMap = lazy(() => import("../../components/discovery/DiscoveryMap"));

const FILTERS_KEY = "bl.search-filters";
const RADII = [5, 10, 20, 50, 100];
type View = "list" | "map" | "both";

function useDesktop(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia("(min-width: 1024px)");
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => true,
  );
}

const PERIOD_OPTIONS: { value: PeriodKey | "all"; label: string }[] = [
  { value: "all", label: "Toutes les dates" },
  { value: "today", label: "Aujourd'hui" },
  { value: "tomorrow", label: "Demain" },
  { value: "weekend", label: "Ce week-end" },
  { value: "week", label: "Cette semaine" },
  { value: "month", label: "Ce mois-ci" },
  { value: "custom", label: "Dates libres" },
];

const fieldClasses =
  "h-10 rounded-xl border border-line-strong bg-surface px-3 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

/** Recherche d'événements et de missions : critères ⇄ URL, filtres, liste, carte. */
const SearchPage = () => {
  const [params, setParams] = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const desktop = useDesktop();
  const categoryLabel = useCategoryLabel();
  const criteria = useMemo(() => parseCriteria(params), [params]);
  const savedId = Number(params.get("saved")) || null;

  const prefs = useDiscoveryPreferences();
  const mapHome = useMapHome();
  const filters = useDiscoveryFilters();
  const savedList = useSavedSearches();
  const savedActions = useSavedSearchActions();

  const [text, setText] = useState(criteria.q ?? "");
  const [prevQ, setPrevQ] = useState(criteria.q ?? "");
  if ((criteria.q ?? "") !== prevQ) {
    setPrevQ(criteria.q ?? "");
    setText(criteria.q ?? "");
  }
  const [userView, setUserView] = useState<View | null>(null);
  const view: View = userView ?? (desktop ? "both" : "list");
  const effectiveView: View = !desktop && view === "both" ? "list" : view;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [hovered, setHovered] = useState<number | null>(null);
  const [orgNames, setOrgNames] = useState<Record<number, string>>({});

  /** Écrit les critères dans l'URL (le paramètre front `saved` est conservé, jamais envoyé à l'API). */
  const apply = (next: SearchCriteria, replace = false) => {
    const out = serializeCriteria(next);
    if (savedId) out.set("saved", String(savedId));
    setParams(out, { replace });
  };
  const update = (patch: Partial<SearchCriteria>) => apply(patchCriteria(criteria, patch));

  // Mémorisation des derniers filtres (préférence ; jamais de lieu ni de coordonnées)
  const remember = user ? prefs.data?.rememberFilters === true : true;
  const prefsReady = !user || prefs.isSuccess || prefs.isError;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (restored || !prefsReady) return;
    setRestored(true);
    if (!remember || params.toString() !== "") return;
    try {
      const raw = safeLocalStorage()?.getItem(FILTERS_KEY);
      if (raw) {
        const stored = parseCriteria(new URLSearchParams(raw));
        if (countFilters(stored) > 0 || stored.mode) setParams(serializeCriteria(stored), { replace: true });
      }
    } catch {
      /* stockage indisponible */
    }
    // Restauration unique au chargement
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsReady]);
  useEffect(() => {
    if (!restored || !prefsReady) return;
    try {
      const storage = safeLocalStorage();
      if (!remember) storage?.removeItem(FILTERS_KEY);
      else storage?.setItem(FILTERS_KEY, serializeCriteria(stripForStorage(criteria)).toString());
    } catch {
      /* ignoré */
    }
  }, [criteria, remember, restored, prefsReady]);

  const search = useDiscoverySearch(criteria, restored);
  const data = search.data;
  const missions = criteria.mode === "missions";
  const hasCenter = typeof criteria.lat === "number" && typeof criteria.lng === "number";
  const place: PlaceValue | null = hasCenter ? { label: criteria.place ?? "Position choisie", lat: criteria.lat as number, lng: criteria.lng as number } : null;

  const organizationName = (id: number) => {
    const fromItems = !missions ? (data?.items as EventCardData[] | undefined)?.find((e) => e.organization?.id === id)?.organization?.name : undefined;
    return orgNames[id] ?? fromItems ?? `Association n°${id}`;
  };

  const savedCurrent = savedId ? savedList.data?.find((s) => s.id === savedId) : undefined;
  const updateSaved = async () => {
    if (!savedCurrent) return;
    setUpdateError("");
    try {
      await DiscoveryApi.updateSavedSearch(savedCurrent.id, { criteria: criteriaToSaved(criteria), version: savedCurrent.version });
      await savedActions.reload();
      setNotice("Recherche enregistrée mise à jour.");
    } catch (e) {
      if (getApiErrorCode(e) === "STALE_SAVED_SEARCH") {
        setUpdateError("Cette recherche a été modifiée ailleurs. Elle a été rechargée : réessayez.");
        await savedActions.reload();
      } else setUpdateError(getApiErrorMessage(e, "La mise à jour a échoué."));
    }
  };

  const suggestedName = [criteria.q, criteria.place, criteria.types?.[0]].filter(Boolean).join(" · ") || "Ma recherche";
  const sortOptions = (Object.keys(SORT_LABELS) as SortKey[]).filter((k) => k !== "compatibility" || user);
  const defaultSort: SortKey = criteria.q ? "relevance" : "date";
  const filterCount = [criteria.types, criteria.domains, criteria.categories, criteria.skills, criteria.organizations, criteria.duration, criteria.timeOfDay, criteria.phase, criteria.urgency, criteria.practical]
    .reduce((n, list) => n + (list?.length ?? 0), 0) + (criteria.availability && criteria.availability !== "all" ? 1 : 0);

  const list = (
    <div className="flex min-w-0 flex-col gap-4">
      {search.isLoading && <LoadingState label="Recherche en cours…" className="py-10" />}
      {search.isError && !data && (
        <Alert>
          Impossible de charger les résultats.{" "}
          <button type="button" className="font-medium underline" onClick={() => search.refetch()}>
            Réessayer
          </button>
        </Alert>
      )}
      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
            <p className="text-sm font-medium text-ink" data-cy="result-count">
              {data.total} {missions ? `mission${data.total > 1 ? "s" : ""}` : `événement${data.total > 1 ? "s" : ""}`}
              {search.isFetching && <span className="ml-2 font-normal text-ink-subtle">Mise à jour…</span>}
            </p>
          </div>
          {data.corrections.map((c) => (
            <p key={c.from} className="text-sm text-ink-muted" data-cy="correction">
              Résultats pour <strong className="text-ink">{c.to}</strong> (au lieu de « {c.from} »).
            </p>
          ))}
          {data.unlocated > 0 && (
            <p className="text-xs text-ink-subtle">
              {data.unlocated} {missions ? "mission" : "événement"}
              {data.unlocated > 1 ? "s" : ""} non localisable{data.unlocated > 1 ? "s" : ""} (sans adresse précise) {hasCenter || criteria.bbox ? "ne figurent pas dans ce périmètre." : "ne peuvent pas être affiché sur la carte."}
            </p>
          )}
          {data.total === 0 ? (
            <Card elevated className="text-center" data-cy="no-results">
              <h2 className="text-lg font-semibold text-ink">Aucun résultat</h2>
              <p className="mt-1 text-sm text-ink-muted">Essayez d'élargir votre recherche.</p>
              {data.widen.length > 0 && (
                <ul className="mt-4 flex flex-wrap justify-center gap-2">
                  {data.widen.map((w) => (
                    <li key={w.key}>
                      <Button variant="secondary" size="sm" data-cy="widen" onClick={() => apply(applyParams(criteria, w.params))}>
                        {w.label}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3">
                <Button variant="ghost" size="sm" onClick={() => apply(resetFilters(criteria))}>
                  Réinitialiser les filtres
                </Button>
              </div>
            </Card>
          ) : (
            <ul
              className={`grid gap-4 ${
                missions || effectiveView === "both" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"
              } ${effectiveView === "both" ? "xl:grid-cols-2" : ""}`}
              data-cy="results"
            >
              {missions
                ? (data.items as MissionCardData[]).map((m) => (
                    <li key={m.slotId} className="flex">
                      <MissionCard mission={m} className="w-full" />
                    </li>
                  ))
                : (data.items as EventCardData[]).map((e) => (
                    <li key={e.id} className="flex">
                      <EventCard event={e} className="w-full" onHover={setHovered} />
                    </li>
                  ))}
            </ul>
          )}
          {data.pages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-center gap-3">
              <Button variant="secondary" size="sm" disabled={data.page <= 1} onClick={() => update({ page: data.page - 1 })}>
                Précédent
              </Button>
              <span className="text-sm text-ink-muted">
                Page {data.page} sur {data.pages}
              </span>
              <Button variant="secondary" size="sm" disabled={data.page >= data.pages} onClick={() => update({ page: data.page + 1 })}>
                Suivant
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );

  const map = (
    <Suspense fallback={<LoadingState label="Chargement de la carte…" className="py-10" />}>
      {mapHome.ready ? (
      <DiscoveryMap
        criteria={criteria}
        home={mapHome.home}
        onSearchArea={(bbox) => update({ bbox })}
        highlightEventId={hovered}
        className="h-[60vh] min-h-72 lg:sticky lg:top-20 lg:h-[75vh]"
      />
      ) : (
        <LoadingState label="Chargement de la carte…" className="py-10" />
      )}
    </Suspense>
  );

  const viewButtons: { value: View; label: string; icon: React.ReactNode }[] = [
    { value: "list", label: "Liste", icon: <List className="h-4 w-4" aria-hidden="true" /> },
    { value: "map", label: "Carte", icon: <MapIcon className="h-4 w-4" aria-hidden="true" /> },
    ...(desktop ? [{ value: "both" as View, label: "Combinée", icon: <Columns2 className="h-4 w-4" aria-hidden="true" /> }] : []),
  ];

  return (
    <div className="px-4 py-6 sm:py-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-4">
        <SectionHeader title="Rechercher" description="Événements et missions de bénévolat, filtrables par lieu, date et besoins." />

        <Card elevated className="flex flex-col gap-3">
          <FilterChips
            label="Type de résultats"
            value={missions ? "missions" : "events"}
            options={[
              { value: "events", label: "Événements" },
              { value: "missions", label: "Missions" },
            ]}
            onChange={(mode) => update({ mode: mode === "missions" ? "missions" : undefined })}
          />
          <SearchBox value={text} onChange={setText} onSubmit={(q) => update({ q: q || undefined })} />
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
            <PlaceField
              value={place}
              onChange={(p) => update(p ? { lat: p.lat, lng: p.lng, place: p.label, radius: criteria.radius ?? 20, bbox: undefined } : { lat: undefined, lng: undefined, radius: undefined, place: undefined })}
            />
            {hasCenter && (
              <div className="flex items-center gap-2">
                <label htmlFor="radius" className="text-sm text-ink-muted">
                  Rayon
                </label>
                <select id="radius" className={fieldClasses} value={RADII.includes(criteria.radius ?? 0) ? String(criteria.radius) : "custom"} onChange={(e) => e.target.value !== "custom" && update({ radius: Number(e.target.value) })}>
                  {RADII.map((r) => (
                    <option key={r} value={r}>
                      {r} km
                    </option>
                  ))}
                  <option value="custom">Personnalisé</option>
                </select>
                {!RADII.includes(criteria.radius ?? 0) && (
                  <input
                    aria-label="Rayon personnalisé en kilomètres"
                    type="number"
                    min={1}
                    max={200}
                    className={`${fieldClasses} w-24`}
                    value={criteria.radius ?? ""}
                    onChange={(e) => update({ radius: e.target.value ? Math.min(200, Math.max(1, Number(e.target.value))) : undefined })}
                  />
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilterChips
              label="Période"
              value={criteria.period ?? "all"}
              options={PERIOD_OPTIONS}
              onChange={(p) => update({ period: p === "all" ? undefined : p, from: undefined, to: undefined })}
            />
          </div>
          {criteria.period === "custom" && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
              <label className="flex items-center gap-2">
                Du
                <input type="date" className={fieldClasses} value={criteria.from ?? ""} onChange={(e) => update({ from: e.target.value || undefined })} />
              </label>
              <label className="flex items-center gap-2">
                au
                <input type="date" className={fieldClasses} min={criteria.from} value={criteria.to ?? ""} onChange={(e) => update({ to: e.target.value || undefined })} />
              </label>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setFiltersOpen(true)} data-cy="open-filters">
                Filtres{filterCount > 0 ? ` (${filterCount})` : ""}
              </Button>
              <label className="flex items-center gap-2 text-sm text-ink-muted">
                Trier par
                <select className={fieldClasses} value={criteria.sort ?? defaultSort} onChange={(e) => update({ sort: e.target.value as SortKey })}>
                  {sortOptions.map((k) => (
                    <option key={k} value={k}>
                      {SORT_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user && (
                <Button variant="secondary" size="sm" icon={<Bookmark className="h-4 w-4" />} onClick={() => setSaveOpen(true)}>
                  Enregistrer cette recherche
                </Button>
              )}
              {user && savedCurrent && (
                <Button variant="secondary" size="sm" icon={<BookmarkCheck className="h-4 w-4" />} onClick={updateSaved}>
                  Mettre à jour la recherche enregistrée
                </Button>
              )}
              <div role="group" aria-label="Affichage" className="flex gap-1">
                {viewButtons.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    aria-pressed={effectiveView === b.value}
                    onClick={() => setUserView(b.value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                      effectiveView === b.value ? "border-brand-600 bg-brand-600 text-white" : "border-line-strong bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {b.icon}
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <ActiveFilterChips
            criteria={criteria}
            categoryLabel={categoryLabel}
            organizationName={organizationName}
            onRemove={(entry) => apply(removeFilter(criteria, entry))}
            onReset={() => apply(resetFilters(criteria))}
          />
        </Card>

        {notice && <Alert tone="success">{notice}</Alert>}
        {updateError && <Alert>{updateError}</Alert>}

        {effectiveView === "list" && list}
        {effectiveView === "map" && map}
        {effectiveView === "both" && (
          <div className="grid gap-4 lg:grid-cols-2">
            {list}
            <div className="min-w-0">{map}</div>
          </div>
        )}
      </div>

      {filtersOpen && (
        <SearchFiltersModal
          isOpen
          criteria={criteria}
          filters={filters.data}
          filtersLoading={filters.isLoading}
          categoryLabel={categoryLabel}
          organizationName={organizationName}
          onKnowOrganization={(id, name) => setOrgNames((n) => ({ ...n, [id]: name }))}
          onApply={(next) => {
            setFiltersOpen(false);
            apply({ ...next, page: undefined });
          }}
          onClose={() => setFiltersOpen(false)}
        />
      )}
      {saveOpen && (
        <SaveSearchModal
          criteria={criteria}
          suggestedName={suggestedName}
          onClose={() => setSaveOpen(false)}
          onSaved={() => {
            setSaveOpen(false);
            setNotice("Recherche enregistrée.");
          }}
        />
      )}
    </div>
  );
};

export default SearchPage;
