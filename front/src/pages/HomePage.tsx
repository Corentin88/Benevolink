import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  CalendarCheck,
  ClipboardList,
  HandHeart,
  Compass,
  ListChecks,
  Map as MapIcon,
  MapPin,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Star,
  UserCheck,
} from "lucide-react";
import HomeTabs from "../components/discovery/HomeTabs";
import PlaceField, { type PlaceValue } from "../components/discovery/PlaceField";
import SearchBox from "../components/discovery/SearchBox";
import Alert from "../components/ui/Alert";
import Card from "../components/ui/Card";
import UiEmptyState from "../components/ui/EmptyState";
import LoadingState from "../components/ui/LoadingState";
import { buttonClasses } from "../components/ui/button.styles";
import { useAuthStore } from "../store/auth.store";
import { useHome, useHomeSections } from "../services/hooks/use-discovery.service";
import type { HomeSection, HomeShortcuts } from "../interfaces/Discovery";
import { formatMissionWhen } from "../utils/discovery-format";
import { searchUrl, serializeCriteria } from "../utils/search-criteria";
import { homeGroup, homeLayout } from "../utils/home-sections";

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
    { key: "decide", label: "Candidatures à traiter", count: s.managedToDecide, to: s.decideEventId ? `/event/${s.decideEventId}/candidatures` : "/mes-evenements", icon: <ClipboardList className={icon} aria-hidden="true" /> },
    { key: "attendance", label: "Présences à enregistrer", count: s.attendanceToRecord, to: s.attendanceEventId ? `/event/${s.attendanceEventId}/presences` : "/mes-evenements", icon: <UserCheck className={icon} aria-hidden="true" /> },
    { key: "apps", label: "Mes candidatures", count: s.myApplications, to: "/mes-candidatures", icon: <ListChecks className={icon} aria-hidden="true" /> },
    { key: "offers", label: "Propositions de place", count: s.offers, to: "/mes-candidatures", icon: <HandHeart className={icon} aria-hidden="true" /> },
    { key: "reconf", label: "Reconfirmations à faire", count: s.reconfirmations, to: "/mes-reconfirmations", icon: <RefreshCw className={icon} aria-hidden="true" /> },
    { key: "reviews", label: "Évaluations à faire", count: s.reviewsToDo, to: "/mon-engagement/evaluations", icon: <Star className={icon} aria-hidden="true" /> },
  ].filter((item) => item.count > 0);
}

const SLOGAN = "L’endroit où l’envie d’aider prend vie, pour faire vivre ensemble chaque événement.";
/** Mise en valeur typographique seulement : le texte affiché reste exactement le slogan. */
const HIGHLIGHT = "prend vie";
const SLOGAN_PARTS = SLOGAN.split(HIGHLIGHT) as [string, string];

/**
 * Présentation Bénévolink : logo animé (entrée + reflet, joués une fois, index.css) et slogan.
 * Mobile : empilés et centrés ; à partir de sm : logo à gauche, slogan à droite.
 */
const HomeHero = () => (
  <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:gap-8 sm:text-left">
    <h1 className="bl-hero-logo shrink-0">
      <span className="bl-hero-shine relative block aspect-[3/2] w-44 overflow-hidden sm:w-56 lg:w-64">
        {/* Logo carré à marges transparentes : cadrage 3:2 centré sur le dessin */}
        <img src="/logo.png" alt="Bénévolink" width={1024} height={1024} className="h-full w-full object-cover" />
      </span>
    </h1>
    <div className="bl-hero-slogan flex min-w-0 flex-col items-center gap-3 sm:items-start">
      <span aria-hidden="true" className="h-1 w-12 rounded-full bg-brand-600" />
      <p className="max-w-xl text-balance text-[1.35rem] font-semibold leading-snug tracking-tight text-ink sm:text-2xl lg:text-[1.75rem]">
        {SLOGAN_PARTS[0]}
        <span className="text-brand-700">{HIGHLIGHT}</span>
        {SLOGAN_PARTS[1]}
      </p>
    </div>
  </div>
);

/** Accueil de découverte : recherche, raccourcis du compte, « À découvrir » en onglets, suivi, thèmes. */
const HomePage = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<PlaceValue | null>(null);
  const home = useHome({ lat: place?.lat, lng: place?.lng });
  const data = home.data;

  // Sections annoncées par l'API : seules celles affichées en cartes sont chargées (les thèmes
  // ne sont que des liens vers la recherche complète)
  const allKeys = useMemo(() => [...(data?.sections ?? []).map((s) => s.key), ...(data?.pending ?? [])], [data]);
  const pendingCards = (data?.pending ?? []).filter((k) => homeGroup(k) !== "themes");
  const more = useHomeSections(pendingCards, { lat: place?.lat, lng: place?.lng }, home.isSuccess);

  const byKey = useMemo(() => {
    const map = new Map<string, HomeSection>();
    for (const s of [...(data?.sections ?? []), ...(more.data?.sections ?? [])]) map.set(s.key, s);
    return map;
  }, [data, more.data]);
  const layout = useMemo(() => {
    const titles = new Map<string, string>((data?.availableSections ?? []).map((a) => [a.key, a.title]));
    for (const [key, s] of byKey) titles.set(key, s.title);
    return homeLayout(allKeys, titles);
  }, [allKeys, byKey, data?.availableSections]);

  const goSearch = (text: string) => {
    const params = serializeCriteria({
      q: text,
      ...(place ? { lat: place.lat, lng: place.lng, place: place.label, radius: 20 } : {}),
    });
    navigate(`/recherche${params.toString() ? `?${params}` : ""}`);
  };

  const loadingMore = pendingCards.length > 0 && more.isLoading;
  const shortcuts = data?.shortcuts ? shortcutList(data.shortcuts) : [];
  const next = data?.nextMission;
  const nothing = !!data && allKeys.length === 0;
  const linkClass =
    "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";

  return (
    <div className="px-4 py-6 sm:py-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-10">
        <section
          aria-label="Rechercher une mission"
          className="relative overflow-hidden rounded-3xl border border-line bg-surface px-4 py-7 shadow-card sm:px-10 sm:py-10"
        >
          {/* Halo très léger derrière le logo (aucun grand dégradé) */}
          <span aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-brand-100/60 blur-3xl" />
          <div className="relative flex flex-col gap-7">
            <HomeHero />
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-gray-50/70 p-3 sm:p-4">
              <SearchBox value={query} onChange={setQuery} onSubmit={goSearch} />
              <PlaceField value={place} onChange={setPlace} />
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link to="/recherche" className={linkClass} data-cy="home-search-link">
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  Recherche avec filtres
                </Link>
                <Link to="/geo-localisation" className={linkClass} data-cy="home-map-link">
                  <MapIcon className="h-4 w-4" aria-hidden="true" />
                  Voir la carte
                </Link>
                {data?.location?.label && (
                  <span className="flex items-center gap-1.5 text-xs text-ink-muted sm:ml-auto" data-cy="home-location">
                    <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                    Suggestions autour de {data.location.label}
                    {data.location.source === "place" && " (votre lieu principal)"}
                  </span>
                )}
              </div>
            </div>
          </div>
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
                <div className="flex flex-wrap gap-2">
                  <Link to="/mes-engagements" className={buttonClasses({ variant: "ghost", size: "sm" })}>
                    Mes engagements
                  </Link>
                  <Link to={`/event/${next.eventId}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                    Voir l'événement
                  </Link>
                </div>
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
          <div className="flex flex-col gap-10" data-cy="home-sections">
            <HomeTabs
              dataCy="home-discover"
              title="À découvrir"
              description={
                data.personalized
                  ? "Une sélection selon votre profil, votre zone et les besoins du moment."
                  : "Les événements et missions qui ont besoin de bénévoles."
              }
              tabs={layout.discover}
              sections={byKey}
              loading={loadingMore}
              failed={more.isError}
            />
            {user && (
              <HomeTabs
                dataCy="home-personal"
                title="Votre suivi"
                description="Vos favoris, les associations que vous suivez et vos recherches enregistrées."
                tabs={layout.personal}
                sections={byKey}
                loading={loadingMore}
                failed={more.isError}
              />
            )}
            {layout.themes.length > 0 && (
              <section aria-labelledby="home-themes" className="flex flex-col gap-3" data-cy="home-themes">
                <h2 id="home-themes" className="text-lg font-semibold tracking-tight text-ink">
                  Explorer par thème
                </h2>
                <ul className="flex flex-wrap gap-2">
                  {layout.themes.map((t) => (
                    <li key={t.key}>
                      <Link
                        to={searchUrl(t.criteria)}
                        className="ds-motion inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm text-ink hover:border-brand-200 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <Compass className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                        {t.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {nothing && (
          <UiEmptyState
            title="Rien à proposer pour le moment"
            description="Aucun événement ni mission ne correspond à votre zone pour l'instant. Élargissez la recherche pour découvrir d'autres opportunités."
            action={{ label: "Parcourir tous les événements", to: "/recherche" }}
          />
        )}

        {user && (
          <div className="flex justify-end border-t border-line pt-4">
            <Link to="/parametres#accueil" className={linkClass}>
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              Personnaliser l'accueil
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default HomePage;
