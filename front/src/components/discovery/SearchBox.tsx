import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { Building2, CalendarDays, Clock, ListChecks, Search, Trash2, X } from "lucide-react";
import { useAuthStore } from "../../store/auth.store";
import { useDiscoveryPreferences } from "../../services/hooks/use-personal-space.service";
import { useSearchHistory, useSearchHistoryActions, useSuggestions } from "../../services/hooks/use-discovery.service";
import { useDebounced } from "../../services/hooks/use-debounced";
import {
  HISTORY_OFF_KEY,
  addEntry,
  clearHistory,
  isHistoryDisabled,
  loadHistory,
  removeEntry,
  safeLocalStorage,
  saveHistory,
  type LocalSearch,
} from "../../utils/search-history";

interface Option {
  id: string;
  group: "history" | "terms" | "events" | "organizations" | "missions";
  label: string;
  hint?: string;
  /** Texte lancé par l'option (recherche) ou navigation directe */
  query?: string;
  to?: string;
  /** Suppression individuelle (historique) */
  onRemove?: () => void;
}

const GROUP_LABELS: Record<Option["group"], string> = {
  history: "Recherches récentes",
  terms: "Suggestions",
  events: "Événements",
  organizations: "Associations",
  missions: "Missions",
};
const GROUP_ICONS = { history: Clock, terms: Search, events: CalendarDays, organizations: Building2, missions: ListChecks } as const;

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  /** Validation d'une recherche (Entrée, suggestion, historique) */
  onSubmit: (query: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}

/**
 * Recherche textuelle partagée (accueil, page de recherche) : suggestions dès 2 caractères,
 * historique des 10 dernières recherches (compte : API ; visiteur : stockage local), combobox ARIA.
 */
const SearchBox = ({ value, onChange, onSubmit, placeholder = "Rechercher un événement, une association, une mission…", label = "Rechercher", className = "" }: SearchBoxProps) => {
  const navigate = useNavigate();
  const uid = useId();
  const listId = `${uid}-list`;
  const user = useAuthStore((state) => state.user);
  const connected = !!user;
  const prefs = useDiscoveryPreferences();
  const historyEnabledForAccount = connected && prefs.data?.searchHistory !== false;
  const accountHistory = useSearchHistory(historyEnabledForAccount);
  const history = useSearchHistoryActions();

  const [localHistory, setLocalHistory] = useState<LocalSearch[]>(() => loadHistory(safeLocalStorage()));
  const [localOff, setLocalOff] = useState(() => isHistoryDisabled(safeLocalStorage()));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapper = useRef<HTMLDivElement>(null);

  const text = value.trim();
  const debounced = useDebounced(text);
  const suggestions = useSuggestions(debounced.length >= 2 && text.length >= 2 ? debounced : "");

  const options = useMemo<Option[]>(() => {
    const out: Option[] = [];
    if (text.length < 2) {
      if (connected) {
        if (historyEnabledForAccount)
          for (const h of Array.isArray(accountHistory.data) ? accountHistory.data : [])
            out.push({ id: `h-${h.id}`, group: "history", label: h.query, query: h.query, onRemove: () => history.remove.mutate(h.id) });
      } else if (!localOff) {
        for (const h of localHistory)
          out.push({
            id: `h-${h.query}`,
            group: "history",
            label: h.query,
            query: h.query,
            onRemove: () => {
              const next = removeEntry(localHistory, h.query);
              setLocalHistory(next);
              saveHistory(safeLocalStorage(), next);
            },
          });
      }
      return out;
    }
    const data = suggestions.data;
    if (!data) return out;
    for (const term of data.terms ?? []) out.push({ id: `t-${term}`, group: "terms", label: term, query: term });
    for (const e of data.events ?? []) out.push({ id: `e-${e.id}`, group: "events", label: e.name, hint: e.city ?? undefined, to: `/event/${e.id}` });
    for (const o of data.organizations ?? []) out.push({ id: `o-${o.id}`, group: "organizations", label: o.name, to: `/club/${o.id}` });
    for (const m of data.missions ?? []) out.push({ id: `m-${m.taskId}`, group: "missions", label: m.name, hint: m.eventName, to: `/event/${m.eventId}` });
    return out;
  }, [text, connected, historyEnabledForAccount, accountHistory.data, history.remove, localOff, localHistory, suggestions.data]);

  const remember = (query: string) => {
    const q = query.trim();
    if (q.length < 2) return;
    if (connected) {
      if (historyEnabledForAccount) history.add.mutate(q);
    } else if (!localOff) {
      const next = addEntry(localHistory, q, Date.now());
      setLocalHistory(next);
      saveHistory(safeLocalStorage(), next);
    }
  };

  const commit = (query: string) => {
    remember(query);
    setOpen(false);
    setActive(-1);
    onSubmit(query.trim());
  };

  const choose = (option: Option) => {
    if (option.to) {
      remember(text);
      setOpen(false);
      navigate(option.to);
    } else if (option.query) {
      onChange(option.query);
      commit(option.query);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i + 1) % options.length : -1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i <= 0 ? options.length - 1 : i - 1) : -1));
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setActive(-1);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = active >= 0 ? options[active] : undefined;
      if (option) choose(option);
      else commit(value);
    }
  };

  const expanded = open && options.length > 0;
  const hasHistory = text.length < 2 && options.some((o) => o.group === "history");
  const loading = text.length >= 2 && suggestions.isFetching;

  const disableLocalHistory = () => {
    clearHistory(safeLocalStorage());
    try {
      safeLocalStorage()?.setItem(HISTORY_OFF_KEY, "1");
    } catch {
      /* stockage indisponible */
    }
    setLocalHistory([]);
    setLocalOff(true);
  };

  let lastGroup: Option["group"] | null = null;
  return (
    <div
      ref={wrapper}
      className={`relative ${className}`}
      onBlur={(event) => {
        if (!wrapper.current?.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          commit(value);
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <label htmlFor={`${uid}-input`} className="sr-only">
            {label}
          </label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden="true" />
          <input
            id={`${uid}-input`}
            type="text"
            role="combobox"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={expanded && active >= 0 ? `${uid}-opt-${active}` : undefined}
            autoComplete="off"
            maxLength={120}
            placeholder={placeholder}
            value={value}
            data-cy="search-input"
            onChange={(event) => {
              onChange(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            className="h-12 w-full rounded-xl border border-line-strong bg-surface pl-10 pr-10 text-sm text-ink placeholder:text-ink-subtle transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          {value && (
            <button
              type="button"
              aria-label="Effacer la recherche"
              onClick={() => {
                onChange("");
                onSubmit("");
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-subtle hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="ds-motion inline-flex h-12 shrink-0 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
        >
          Rechercher
        </button>
      </form>

      <p className="sr-only" role="status" aria-live="polite">
        {expanded ? `${options.length} suggestion${options.length > 1 ? "s" : ""} disponible${options.length > 1 ? "s" : ""}` : loading ? "Recherche de suggestions…" : ""}
      </p>

      {expanded && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
          <ul id={listId} role="listbox" aria-label="Suggestions de recherche" className="max-h-80 overflow-y-auto py-1">
            {options.map((option, index) => {
              const Icon = GROUP_ICONS[option.group];
              const header = option.group !== lastGroup;
              lastGroup = option.group;
              return (
                <li key={option.id} role="presentation">
                  {header && <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-ink-subtle">{GROUP_LABELS[option.group]}</p>}
                  <div className="flex items-center">
                    <div
                      id={`${uid}-opt-${index}`}
                      role="option"
                      aria-selected={index === active}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(option)}
                      className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-2 text-sm text-ink ${index === active ? "bg-brand-50" : "hover:bg-gray-50"}`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                      <span className="truncate">{option.label}</span>
                      {option.hint && <span className="truncate text-xs text-ink-subtle">{option.hint}</span>}
                    </div>
                    {option.onRemove && (
                      <button
                        type="button"
                        aria-label={`Supprimer « ${option.label} » de l'historique`}
                        onClick={option.onRemove}
                        className="mr-1 rounded-lg p-1.5 text-ink-subtle hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {hasHistory && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs">
              <button
                type="button"
                onClick={() => (connected ? history.clear.mutate() : (clearHistory(safeLocalStorage()), setLocalHistory([])))}
                className="inline-flex items-center gap-1 rounded text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Effacer l'historique
              </button>
              {!connected && (
                <button
                  type="button"
                  onClick={disableLocalHistory}
                  className="rounded text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  Ne plus mémoriser
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {!connected && localOff && (
        <p className="mt-1 text-xs text-ink-subtle">
          Historique désactivé sur cet appareil.{" "}
          <button
            type="button"
            onClick={() => {
              try {
                safeLocalStorage()?.removeItem(HISTORY_OFF_KEY);
              } catch {
                /* ignoré */
              }
              setLocalOff(false);
            }}
            className="rounded underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Réactiver
          </button>
        </p>
      )}
    </div>
  );
};

export default SearchBox;
