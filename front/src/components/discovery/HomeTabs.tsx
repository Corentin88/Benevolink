import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Carousel from "./Carousel";
import EventCard from "./EventCard";
import MissionCard from "./MissionCard";
import LoadingState from "../ui/LoadingState";
import type { EventCardData, HomeSection, MissionCardData } from "../../interfaces/Discovery";
import type { HomeTab } from "../../utils/home-sections";
import { searchUrl } from "../../utils/search-criteria";

interface HomeTabsProps {
  title: string;
  description?: ReactNode;
  tabs: HomeTab[];
  /** Sections déjà chargées, par clé */
  sections: ReadonlyMap<string, HomeSection>;
  /** Chargement des sections annoncées en attente (onglet sans données = indicateur) */
  loading: boolean;
  failed: boolean;
  dataCy?: string;
}

const SectionContent = ({ section }: { section: HomeSection }) => {
  const items =
    section.kind === "missions"
      ? (section.items as MissionCardData[]).map((m) => ({ id: m.slotId, node: <MissionCard mission={m} /> }))
      : (section.items as EventCardData[]).map((e) => ({ id: e.id, node: <EventCard event={e} /> }));
  return (
    <Carousel
      title={section.title}
      titleHidden
      items={items}
      seeAllTo={section.seeAll ? searchUrl(section.seeAll) : null}
      layout={items.length <= 2 ? "grid" : "scroll"}
    />
  );
};

/**
 * Zone de l'accueil à onglets (motif ARIA « tabs ») : un seul carrousel visible à la fois au lieu
 * d'un empilement de sections. Flèches gauche/droite, Début et Fin pour changer d'onglet.
 */
const HomeTabs = ({ title, description, tabs, sections, loading, failed, dataCy }: HomeTabsProps) => {
  const baseId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  if (tabs.length === 0) return null;
  const active = tabs.find((t) => t.key === chosen) ?? tabs[0];
  const section = sections.get(active.key);

  const select = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    setChosen(tab.key);
    refs.current.get(tab.key)?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "ArrowRight") select(index + 1);
    else if (e.key === "ArrowLeft") select(index - 1);
    else if (e.key === "Home") select(0);
    else if (e.key === "End") select(tabs.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <section aria-labelledby={`${baseId}-title`} className="flex flex-col gap-4" data-cy={dataCy}>
      <div className="flex flex-col gap-1">
        <h2 id={`${baseId}-title`} className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
          {title}
        </h2>
        {description && <p className="text-sm text-ink-muted">{description}</p>}
      </div>
      <div
        role="tablist"
        aria-label={title}
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {tabs.map((tab, index) => {
          const selected = tab.key === active.key;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                if (el) refs.current.set(tab.key, el);
                else refs.current.delete(tab.key);
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              title={tab.title}
              data-cy="home-tab"
              onClick={() => setChosen(tab.key)}
              onKeyDown={(e) => onKey(e, index)}
              className={`ds-motion shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                selected
                  ? "border-brand-700 bg-brand-700 text-white shadow-sm"
                  : "border-line bg-surface text-ink-muted hover:border-brand-200 hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${active.key}`} className="min-w-0">
        {section && section.items.length > 0 ? (
          <SectionContent key={section.key} section={section} />
        ) : failed ? (
          <p className="text-sm text-ink-muted">Cette sélection n'a pas pu être chargée.</p>
        ) : loading ? (
          <LoadingState label="Chargement…" className="py-8" />
        ) : (
          <p className="text-sm text-ink-muted">Rien à proposer dans cette sélection pour le moment.</p>
        )}
      </div>
    </section>
  );
};

export default HomeTabs;
