import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { MAX_DOMAINS } from "../../interfaces/Account";
import type { DiscoveryPreferences } from "../../interfaces/Discovery";
import { useMyDomains, useReplaceMyDomains } from "../../services/hooks/use-account.service";
import { useGetDomain } from "../../services/hooks/use-domain.service";
import {
  useDiscoveryFilters,
  useDiscoveryPreferences,
  useHomeAvailableSections,
  useUpdateDiscoveryPreferences,
} from "../../services/hooks/use-personal-space.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { Toggle } from "./NotificationPreferencesSection";

/** Pastilles à cocher (cases natives rendues en boutons `role="checkbox"`). */
const ChipChoices = ({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
}) => (
  <ul className="flex flex-wrap gap-2" aria-label={label}>
    {options.map((option) => {
      const active = selected.includes(option.value);
      return (
        <li key={option.value}>
          <button
            type="button"
            role="checkbox"
            aria-checked={active}
            onClick={() => onToggle(option.value)}
            className={`ds-motion text-sm px-3 py-1.5 rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
              active
                ? "bg-brand-100 text-brand-700 border-brand-200 font-medium"
                : "bg-surface text-ink-muted border-line-strong hover:text-ink"
            }`}
          >
            {option.label}
          </button>
        </li>
      );
    })}
  </ul>
);

const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Choix manuel des sections de l'accueil : cocher / décocher, monter / descendre, réinitialiser. */
const HomeSectionsEditor = ({
  prefs,
  available,
}: {
  prefs: DiscoveryPreferences;
  available: { key: string; title: string }[];
}) => {
  const update = useUpdateDiscoveryPreferences();
  const initial = prefs.homeSections;
  // Ordre complet : sections choisies d'abord (dans leur ordre), puis les autres
  const buildOrder = (chosen: string[] | null) => {
    const known = available.map((s) => s.key);
    const picked = (chosen ?? known).filter((k) => known.includes(k));
    return { order: [...picked, ...known.filter((k) => !picked.includes(k))], checked: picked };
  };
  const [state, setState] = useState(() => buildOrder(initial));
  const [saved, setSaved] = useState(false);
  const titles = new Map(available.map((s) => [s.key, s.title]));

  const move = (key: string, delta: -1 | 1) => {
    setSaved(false);
    setState(({ order, checked }) => {
      const index = order.indexOf(key);
      const target = index + delta;
      if (target < 0 || target >= order.length) return { order, checked };
      const next = [...order];
      [next[index], next[target]] = [next[target], next[index]];
      return { order: next, checked };
    });
  };
  const toggle = (key: string) => {
    setSaved(false);
    setState(({ order, checked }) => ({
      order,
      checked: checked.includes(key) ? checked.filter((k) => k !== key) : [...checked, key],
    }));
  };

  const ordered = state.order.filter((k) => state.checked.includes(k));
  const dirty = initial === null ? true : !same(ordered, initial);

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Sections de l'accueil">
        {state.order.map((key, index) => (
          <li key={key} className="flex items-center gap-2 px-3 py-2">
            <input
              id={`home-section-${key}`}
              type="checkbox"
              className="checkbox checkbox-sm checkbox-success"
              checked={state.checked.includes(key)}
              onChange={() => toggle(key)}
            />
            <label htmlFor={`home-section-${key}`} className="flex-1 min-w-0 text-sm text-ink cursor-pointer break-words">
              {titles.get(key) ?? key}
            </label>
            <button
              type="button"
              aria-label={`Monter la section ${titles.get(key) ?? key}`}
              disabled={index === 0}
              onClick={() => move(key, -1)}
              className="p-1.5 rounded-lg text-ink-muted hover:bg-gray-100 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <ArrowUp className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Descendre la section ${titles.get(key) ?? key}`}
              disabled={index === state.order.length - 1}
              onClick={() => move(key, 1)}
              className="p-1.5 rounded-lg text-ink-muted hover:bg-gray-100 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <ArrowDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          loading={update.isPending}
          disabled={!dirty || ordered.length === 0}
          onClick={() => update.mutate({ homeSections: ordered }, { onSuccess: () => setSaved(true) })}
        >
          Enregistrer mes sections
        </Button>
        {initial !== null && (
          <Button
            variant="secondary"
            icon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
            loading={update.isPending}
            onClick={() =>
              update.mutate(
                { homeSections: null },
                {
                  onSuccess: () => {
                    setSaved(true);
                    setState(buildOrder(null));
                  },
                },
              )
            }
          >
            Réinitialiser
          </Button>
        )}
      </div>
      {ordered.length === 0 && <p className="text-xs text-amber-800">Gardez au moins une section ou réinitialisez.</p>}
      {update.isError && <Alert>{getApiErrorMessage(update.error, "Sections non enregistrées.")}</Alert>}
      <p aria-live="polite" className="text-xs text-brand-700 min-h-4">
        {saved ? "Sections enregistrées." : ""}
      </p>
    </div>
  );
};

/** Catégories de mission souhaitées et types d'événement (domaines d'intérêt), enregistrés ensemble. */
const InterestsEditor = ({ prefs, domainsInitial }: { prefs: DiscoveryPreferences; domainsInitial: string[] }) => {
  const filters = useDiscoveryFilters();
  const catalog = useGetDomain();
  const updatePrefs = useUpdateDiscoveryPreferences();
  const replaceDomains = useReplaceMyDomains();
  const [categories, setCategories] = useState(prefs.preferredCategories);
  const [domains, setDomains] = useState(domainsInitial);
  const [saved, setSaved] = useState(false);

  const categoryOptions = (filters.data?.categories ?? []).map((c) => ({ value: c.name, label: c.label }));
  // Catégorie enregistrée mais retirée du catalogue : reste visible pour pouvoir la décocher
  for (const name of categories) {
    if (!categoryOptions.some((o) => o.value === name)) categoryOptions.push({ value: name, label: name });
  }
  const domainOptions = [...new Set([...(catalog.data ?? []).map((d) => d.name), ...domains])].map((d) => ({ value: d, label: d }));

  const save = async () => {
    setSaved(false);
    try {
      await updatePrefs.mutateAsync({ preferredCategories: categories });
      await replaceDomains.mutateAsync(domains);
      setSaved(true);
    } catch {
      // Erreurs affichées via les mutations
    }
  };
  const error = updatePrefs.error ?? replaceDomains.error;

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-ink">Ce que je souhaite faire ou découvrir</h3>
        <p className="text-xs text-ink-muted mt-1 mb-2">
          Catégories de missions qui vous attirent. Elles orientent les recommandations, sans rien vous imposer et sans
          certifier une compétence.
        </p>
        {filters.isLoading ? (
          <LoadingState label="Chargement des catégories…" className="py-3" />
        ) : categoryOptions.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucune catégorie n&apos;est proposée pour le moment.</p>
        ) : (
          <ChipChoices
            label="Catégories de mission préférées"
            options={categoryOptions}
            selected={categories}
            onToggle={(v) => {
              setSaved(false);
              setCategories((c) => (c.includes(v) ? c.filter((x) => x !== v) : [...c, v]));
            }}
          />
        )}
      </div>
      <div>
        <h3 className="text-sm font-semibold text-ink">Types d&apos;événement préférés</h3>
        <p className="text-xs text-ink-muted mt-1 mb-2">
          Ce sont vos domaines d&apos;intérêt de profil ({domains.length}/{MAX_DOMAINS}).
        </p>
        {domainOptions.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucun type d&apos;événement n&apos;est proposé pour le moment.</p>
        ) : (
          <ChipChoices
            label="Types d'événement préférés"
            options={domainOptions}
            selected={domains}
            onToggle={(v) => {
              setSaved(false);
              setDomains((d) => (d.includes(v) ? d.filter((x) => x !== v) : d.length >= MAX_DOMAINS ? d : [...d, v]));
            }}
          />
        )}
      </div>
      {error && <Alert>{getApiErrorMessage(error, "Préférences non enregistrées.")}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} loading={updatePrefs.isPending || replaceDomains.isPending}>
          Enregistrer mes préférences
        </Button>
        <p aria-live="polite" className="text-xs text-brand-700">
          {saved ? "Préférences enregistrées." : ""}
        </p>
      </div>
    </div>
  );
};

/** « Accueil et recommandations » (lot 8) : personnalisation, sections, catégories et types préférés. */
const HomePreferencesSection = () => {
  const prefsQuery = useDiscoveryPreferences();
  const sectionsQuery = useHomeAvailableSections();
  const domainsQuery = useMyDomains();
  const update = useUpdateDiscoveryPreferences();
  const { hash } = useLocation();
  const prefs = prefsQuery.data;
  const [manual, setManual] = useState(false);

  useEffect(() => {
    if (hash === "#accueil" && prefs) document.getElementById("accueil")?.scrollIntoView({ block: "start" });
  }, [hash, prefs]);

  const showManual = manual || (prefs?.homeSections ?? null) !== null;

  return (
    <Card elevated as="section" id="accueil" className="scroll-mt-20">
      <SectionHeader as="h2" className="!mb-4" title="Accueil et recommandations" />
      {prefsQuery.isLoading || domainsQuery.isLoading ? (
        <LoadingState label="Chargement de vos préférences…" className="py-6" />
      ) : prefsQuery.isError || !prefs || domainsQuery.isError || !domainsQuery.data ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(prefsQuery.error ?? domainsQuery.error, "Impossible de charger vos préférences.")}</Alert>
          <Button
            variant="secondary"
            onClick={() => {
              prefsQuery.refetch();
              domainsQuery.refetch();
            }}
          >
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          <div>
            <Toggle
              label="Personnalisation automatique"
              hint="L'accueil propose des événements selon vos lieux, vos favoris, vos candidatures et vos préférences. Désactivée : accueil identique pour tous."
              checked={prefs.personalization}
              busy={update.isPending && update.variables?.personalization !== undefined}
              onChange={(v) => update.mutate({ personalization: v })}
            />
            {update.isError && <Alert>{getApiErrorMessage(update.error, "Préférence non enregistrée.")}</Alert>}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Sections de l&apos;accueil</h3>
            {!showManual ? (
              <div className="mt-1 space-y-2">
                <p className="text-xs text-ink-muted">Ordre et sections choisis automatiquement.</p>
                <Button variant="secondary" onClick={() => setManual(true)}>
                  Choisir mes sections
                </Button>
              </div>
            ) : sectionsQuery.isLoading ? (
              <LoadingState label="Chargement des sections…" className="py-3" />
            ) : sectionsQuery.isError || !sectionsQuery.data ? (
              <div className="space-y-2">
                <Alert>Impossible de charger les sections disponibles.</Alert>
                <Button variant="secondary" onClick={() => sectionsQuery.refetch()}>
                  Réessayer
                </Button>
              </div>
            ) : (
              <div className="mt-2">
                <HomeSectionsEditor
                  prefs={prefs}
                  available={sectionsQuery.data}
                />
              </div>
            )}
          </div>

          <InterestsEditor
            prefs={prefs}
            domainsInitial={domainsQuery.data}
          />
        </div>
      )}
    </Card>
  );
};

export default HomePreferencesSection;
