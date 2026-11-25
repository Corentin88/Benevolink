import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  CalendarCheck,
  ClipboardList,
  HandHeart,
  ListChecks,
  MapPin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Star,
  UserCheck,
} from "lucide-react";
import Carousel from "../components/discovery/Carousel";
import EventCard from "../components/discovery/EventCard";
import MissionCard from "../components/discovery/MissionCard";
import PlaceField, { type PlaceValue } from "../components/discovery/PlaceField";
import SearchBox from "../components/discovery/SearchBox";
import Alert from "../components/ui/Alert";
import Card from "../components/ui/Card";
import UiEmptyState from "../components/ui/EmptyState";
import LoadingState from "../components/ui/LoadingState";
import { buttonClasses } from "../components/ui/button.styles";
import { useAuthStore } from "../store/auth.store";
import { useHome, useHomeSections } from "../services/hooks/use-discovery.service";
import type { EventCardData, HomeSection, HomeShortcuts, MissionCardData } from "../interfaces/Discovery";
import { formatMissionWhen } from "../utils/discovery-format";
import { searchUrl, serializeCriteria } from "../utils/search-criteria";
import { homeBlocks } from "../utils/home-sections";

interface Shortcut {
  key: string;
  label: string;
  count: number;
  to: string;
  icon: ReactNode;
}

function shortcutList(s: HomeShortcuts): Shortcut[] {
  const icon = "h-4 w-4";
  return [
    { key: "managed", label: "Mes événements à venir", count: s.managedEvents, to: "/mes-evenements", icon: <CalendarCheck className={icon} aria-hidden="true" /> },
    { key: "decide", label: "Candidatures à traiter", count: s.managedToDecide, to: "/mes-evenements", icon: <ClipboardList className={icon} aria-hidden="true" /> },
    { key: "attendance", label: "Présences à enregistrer", count: s.attendanceToRecord, to: "/mes-evenements", icon: <UserCheck className={icon} aria-hidden="true" /> },
    { key: "apps", label: "Mes candidatures", count: s.myApplications, to: "/mes-candidatures", icon: <ListChecks className={icon} aria-hidden="true" /> },
    { key: "offers", label: "Propositions de place", count: s.offers, to: "/mes-candidatures", icon: <HandHeart className={icon} aria-hidden="true" /> },
    { key: "reconf", label: "Reconfirmations à faire", count: s.reconfirmations, to: "/mes-reconfirmations", icon: <RefreshCw className={icon} aria-hidden="true" /> },
    { key: "reviews", label: "Évaluations à faire", count: s.reviewsToDo, to: "/mon-engagement/evaluations", icon: <Star className={icon} aria-hidden="true" /> },
  ].filter((item) => item.count > 0);
}

const SLOGAN = "L’endroit où l’envie d’aider prend vie, pour faire vivre ensemble chaque événement.";

const SectionItems = ({ section, compact = false }: { section: HomeSection; compact?: boolean }) => {
  const items =
    section.kind === "missions"
      ? (section.items as MissionCardData[]).map((m) => ({ id: m.slotId, node: <MissionCard mission={m} /> }))
      : (section.items as EventCardData[]).map((e) => ({ id: e.id, node: <EventCard event={e} /> }));
  return (
    <Carousel
      title={section.title}
      items={items}
      seeAllTo={section.seeAll ? searchUrl(section.seeAll) : null}
      layout={compact ? "grid" : "scroll"}
    />
  );
};

/** Présentation Bénévolink : logo et slogan, animation d'entrée jouée une fois (index.css). */
const HomeHero = () => (
  <div className="flex flex-col items-center text-center">
    <h1 className="bl-hero-logo">
      <span className="bl-hero-shine relative block aspect-[3/2] w-40 overflow-hidden sm:w-52">
        {/* Logo carré à marges transparentes : cadrage 3:2 centré sur le dessin */}
        <img src="/logo.png" alt="Bénévolink" width={1024} height={1024} className="h-full w-full object-cover" />
      </span>
    </h1>
    <p className="bl-hero-slogan mt-2 max-w-xl text-balance text-lg font-medium text-ink sm:text-xl">{SLOGAN}</p>
  </div>
);


/** Vrai quand l'élément approche de l'écran (ou après un court délai) : chargement progressif. */
function useNearViewport(): [React.RefObject<HTMLDivElement | null>, boolean] {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setNear(true), 1200);
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return () => window.clearTimeout(timer);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  return [ref, near];
}

/** Accueil de découverte : recherche, raccourcis du compte, sections d'événements et de missions. */
const HomePage = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<PlaceValue | null>(null);
  const home = useHome({ lat: place?.lat, lng: place?.lng });
  const [sentinel, near] = useNearViewport();
  const pending = home.data?.pending ?? [];
  const more = useHomeSections(pending, { lat: place?.lat, lng: place?.lng }, near && home.isSuccess);

  const goSearch = (text: string) => {
    const params = serializeCriteria({
      q: text,
      ...(place ? { lat: place.lat, lng: place.lng, place: place.label, radius: 20 } : {}),
    });
    navigate(`/recherche${params.toString() ? `?${params}` : ""}`);
  };

  const data = home.data;
  const sections: HomeSection[] = [...(data?.sections ?? []), ...(more.data?.sections ?? [])];
  const waitingMore = !!data && pending.length > 0 && !more.data && !more.isError;
  const shortcuts = data?.shortcuts ? shortcutList(data.shortcuts) : [];
  const next = data?.nextMission;

  return (
    <div className="px-4 py-6 sm:py-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <section aria-label="Rechercher une mission" className="flex flex-col gap-4">
          <HomeHero />
          <Card elevated className="flex flex-col gap-3">
            <SearchBox value={query} onChange={setQuery} onSubmit={goSearch} />
            <PlaceField value={place} onChange={setPlace} />
          </Card>
          {data?.location?.label && (
            <p className="flex items-center gap-1.5 text-sm text-ink-muted" data-cy="home-location">
              <MapPin className="h-4 w-4 text-brand-600" aria-hidden="true" />
              Suggestions autour de {data.location?.label}
              {data.location?.source === "place" && " (votre lieu principal)"}
            </p>
          )}
        </section>

        {home.isLoading && <LoadingState label="Chargement des suggestions…" className="py-10" />}
        {home.isError && (
          <Alert>
            Les suggestions n'ont pas pu être chargées.{" "}
            <button type="button" onClick={() => home.refetch()} className="font-medium underline">
              Réessayer
            </button>
          </Alert>
        )}

        {data && user && (shortcuts.length > 0 || data.shortcuts?.canCreateEvent || next) && (
          <section aria-labelledby="home-shortcuts" className="flex flex-col gap-3">
            <h2 id="home-shortcuts" className="sr-only">
              Vos raccourcis
            </h2>
            {next && (
              <Card as="div" className="flex flex-wrap items-center justify-between gap-3 border-brand-200 bg-brand-50/50" data-cy="next-mission">
                <div className="flex min-w-0 items-center gap-3">
                  <CalendarCheck className="h-6 w-6 shrink-0 text-brand-600" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-wide text-brand-700">Votre prochaine mission</p>
                    <p className="truncate text-sm font-semibold text-ink">
                      {next.taskName} · {next.eventName}
                    </p>
                    <p className="text-xs text-ink-muted">{formatMissionWhen(next.start, next.end, next.timezone)}</p>
                  </div>
                </div>
                <Link to={`/event/${next.eventId}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                  Voir l'événement
                </Link>
              </Card>
            )}
            <ul className="flex flex-wrap gap-2">
              {shortcuts.map((s) => (
                <li key={s.key}>
                  <Link
                    to={s.to}
                    className="ds-motion inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-medium text-ink shadow-card hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <span className="text-brand-600">{s.icon}</span>
                    {s.label}
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">{s.count}</span>
                  </Link>
                </li>
              ))}
              {data.shortcuts?.canCreateEvent && (
                <li>
                  <Link to="/event/create" className={buttonClasses({ variant: "primary", size: "md" })}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Créer un événement
                  </Link>
                </li>
              )}
            </ul>
          </section>
        )}

        {data && (
          <div className="flex flex-col gap-8" data-cy="home-sections">
            {homeBlocks(sections).map((block) =>
              block.compact ? (
                <div key={block.sections.map((s) => s.key).join("+")} className="grid gap-8 lg:grid-cols-2">
                  {block.sections.map((section) => (
                    <SectionItems key={section.key} section={section} compact />
                  ))}
                </div>
              ) : (
                <SectionItems key={block.section.key} section={block.section} />
              ),
            )}
          </div>
        )}

        <div ref={sentinel} aria-hidden="true" />
        {waitingMore && <LoadingState label="Chargement des autres suggestions…" className="py-4" />}
        {more.isError && <Alert>Certaines suggestions n'ont pas pu être chargées.</Alert>}

        {data && !waitingMore && !more.isFetching && sections.every((s) => s.items.length === 0) && (
          <UiEmptyState
            title="Rien à proposer pour le moment"
            description="Aucun événement ni mission ne correspond à votre zone pour l'instant. Élargissez la recherche pour découvrir d'autres opportunités."
            action={{ label: "Parcourir tous les événements", to: "/recherche" }}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <Link to="/recherche" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            Voir tous les événements
          </Link>
          {user && (
            <Link to="/parametres#accueil" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Personnaliser l'accueil
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};

export default HomePage;
