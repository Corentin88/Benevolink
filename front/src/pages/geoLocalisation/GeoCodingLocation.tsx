import { lazy, Suspense } from "react";
import { Link, useNavigate } from "react-router";
import { Map as MapIcon } from "lucide-react";
import LoadingState from "../../components/ui/LoadingState";
import type { SearchCriteria } from "../../interfaces/Discovery";
import { useMapHome } from "../../services/hooks/use-personal-space.service";

/**
 * Ancienne page « carte » (/geo-localisation), conservée pour les liens existants. Lot 8 : même
 * composant MapLibre que la recherche (OpenFreeMap, regroupements, aperçus, données
 * `GET /discovery/map`) ; plus aucune dépendance Leaflet ni icône distante.
 */
const DiscoveryMap = lazy(() => import("../../components/discovery/DiscoveryMap"));

const CRITERIA: SearchCriteria = { mode: "events" };

export default function GeoCodingLocation() {
  const navigate = useNavigate();
  const mapHome = useMapHome();
  return (
    <section aria-labelledby="map-page-title" className="mx-auto w-full max-w-6xl px-4 py-6 flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 id="map-page-title" className="text-2xl font-bold text-ink flex items-center gap-2">
            <MapIcon className="w-6 h-6 text-brand-700" aria-hidden="true" />
            Carte des événements
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Événements publiés et en cours. Déplacez la carte puis lancez une recherche dans la zone.
          </p>
        </div>
        <Link to="/recherche" className="link link-hover text-sm font-medium text-brand-700">
          Recherche avec filtres
        </Link>
      </header>
      {mapHome.home && (
        <p className="text-sm text-ink-muted" data-cy="map-home">
          Vue centrée sur votre lieu principal : {mapHome.home.label}.{" "}
          <Link to="/parametres#lieux" className="font-medium text-brand-700 underline">
            Modifier mes lieux
          </Link>
        </p>
      )}
      <Suspense fallback={<LoadingState label="Chargement de la carte…" />}>
        {mapHome.ready && (
        <DiscoveryMap
          criteria={CRITERIA}
          home={mapHome.home}
          onSearchArea={(bbox) => navigate(`/recherche?bbox=${encodeURIComponent(bbox)}`)}
          className="h-[70vh] min-h-[320px]"
        />
        )}
      </Suspense>
    </section>
  );
}
