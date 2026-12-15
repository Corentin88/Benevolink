import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Map, Layer, NavigationControl, FullscreenControl, Popup, Source, type MapRef } from "@vis.gl/react-maplibre";
import type { MapLayerMouseEvent } from "@vis.gl/react-maplibre";
import { CalendarDays, LocateFixed, MapPinOff, Navigation, Search } from "lucide-react";
import EventCard from "./EventCard";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import { buttonClasses } from "../ui/button.styles";
import { useDiscoveryMap, useEventPreview } from "../../services/hooks/use-discovery.service";
import type { MapPoint, SearchCriteria } from "../../interfaces/Discovery";
import {
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  MAP_ATTRIBUTIONS,
  MAP_COLORS,
  MAP_FONT,
  MAP_PRIVACY_NOTICE,
  MAP_STYLE_URL,
  webglAvailable,
  zoomForRadius,
} from "../../config/map";
import type { MapHome } from "../../utils/map-home";
import { groupStacks, shouldListCluster, sortStack, stackKey } from "../../utils/map-stacks";
import { formatCardDates } from "../../utils/discovery-format";
import { bboxString, circlePolygon, clampZoom, directionsUrl, parseBbox } from "../../utils/map-geometry";

interface DiscoveryMapProps {
  criteria: SearchCriteria;
  /** « Rechercher dans cette zone » : bbox arrondie à 3 décimales */
  onSearchArea: (bbox: string) => void;
  /** Événement survolé dans la liste (mise en évidence du marqueur) */
  highlightEventId?: number | null;
  className?: string;
  /** Zone habituelle (lieu principal) quand la recherche n'a ni lieu ni zone ; null = France */
  home?: MapHome | null;
}

const HIGHLIGHT_LAYER = "event-highlight";
const LAYERS = { cluster: "clusters", point: "unclustered", serverCluster: "server-clusters" } as const;

/** Zoom au-delà duquel MapLibre ne regroupe plus (points superposés : liste de choix) */
const CLUSTER_MAX_ZOOM = 14;

function pointsToGeoJson(points: MapPoint[], stacks: Map<string, MapPoint[]>) {
  return {
    type: "FeatureCollection" as const,
    features: points.map((p, index) => {
      const key = stackKey(p);
      return {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        properties: { eventId: p.eventId, kind: p.kind, name: p.name, index, stack: key, stackSize: stacks.get(key)?.length ?? 1 },
      };
    }),
  };
}

/** Liste des points superposés ouverte dans la bulle */
interface StackChoice {
  lng: number;
  lat: number;
  points: MapPoint[];
}

/** Carte de découverte : clusters, aperçu au clic, rayon, recherche par zone. Chargée à la demande (React.lazy). */
const DiscoveryMap = ({ criteria, onSearchArea, highlightEventId = null, className = "", home = null }: DiscoveryMapProps) => {
  const mapRef = useRef<MapRef | null>(null);
  const loadedRef = useRef(false);
  const [supported] = useState(() => webglAvailable());
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<{ eventId: number; lng: number; lat: number } | null>(null);
  const [stack, setStack] = useState<StackChoice | null>(null);
  const [cursor, setCursor] = useState("");
  const coarse = useMemo(() => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches, []);

  const { data, isFetching, isError } = useDiscoveryMap(criteria, clampZoom(zoom), supported && !failed);
  const preview = useEventPreview(selected?.eventId ?? null);

  const bbox = parseBbox(criteria.bbox);
  const hasCenter = typeof criteria.lat === "number" && typeof criteria.lng === "number";

  const initialViewState = useMemo(() => {
    if (bbox) return { bounds: [bbox[0], bbox[1], bbox[2], bbox[3]] as [number, number, number, number] };
    if (hasCenter) return { longitude: criteria.lng as number, latitude: criteria.lat as number, zoom: zoomForRadius(criteria.radius) };
    if (home) return { longitude: home.lng, latitude: home.lat, zoom: zoomForRadius(home.radiusKm) };
    return { longitude: DEFAULT_CENTER[0], latitude: DEFAULT_CENTER[1], zoom: DEFAULT_ZOOM };
    // Vue initiale seulement : les changements de critères recentrent via l'effet ci-dessous
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Centre la vue sur le lieu choisi, la zone, ou à défaut sur les résultats. */
  const recenter = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (bbox) {
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 20, duration: 400 });
    } else if (hasCenter) {
      map.easeTo({ center: [criteria.lng as number, criteria.lat as number], zoom: zoomForRadius(criteria.radius), duration: 500 });
    } else if (home) {
      map.easeTo({ center: [home.lng, home.lat], zoom: zoomForRadius(home.radiusKm), duration: 500 });
    } else if (data && data.points.length > 0) {
      const lngs = data.points.map((p) => p.lng);
      const lats = data.points.map((p) => p.lat);
      map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 50, maxZoom: 12, duration: 500 });
    } else {
      map.easeTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, duration: 500 });
    }
    setDirty(false);
  }, [bbox, hasCenter, criteria.lat, criteria.lng, criteria.radius, data, home]);

  // Nouveau lieu / nouvelle zone choisis dans les filtres : la vue suit (pas à chaque déplacement manuel)
  const geoKey = `${criteria.bbox ?? ""}|${criteria.lat ?? ""}|${criteria.lng ?? ""}|${criteria.radius ?? ""}`;
  const appliedGeo = useRef(geoKey);
  useEffect(() => {
    if (appliedGeo.current === geoKey) return;
    appliedGeo.current = geoKey;
    // Une zone issue d'un déplacement de l'utilisateur ne recentre pas
    if (!criteria.bbox) recenter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoKey]);

  // Sans lieu, première réponse : cadrage sur les résultats
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !data || data.points.length === 0 || hasCenter || bbox || home) return;
    fitted.current = true;
    recenter();
  }, [data, hasCenter, bbox, home, recenter]);

  const stacks = useMemo(() => groupStacks(data?.points ?? []), [data?.points]);
  const geojson = useMemo(() => pointsToGeoJson(data?.points ?? [], stacks), [data?.points, stacks]);
  const serverClusters = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: (data?.clusters ?? []).map((c) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [c.lng, c.lat] },
        properties: { count: c.count },
      })),
    }),
    [data?.clusters],
  );
  const radius = useMemo(
    () => (hasCenter && !bbox && criteria.radius ? circlePolygon(criteria.lat as number, criteria.lng as number, criteria.radius) : null),
    [hasCenter, bbox, criteria.lat, criteria.lng, criteria.radius],
  );

  const onClick = async (event: MapLayerMouseEvent) => {
    const feature = event.features?.[0];
    const map = mapRef.current;
    if (!feature || !map) {
      setSelected(null);
      setStack(null);
      return;
    }
    const geometry = feature.geometry as unknown as { coordinates: [number, number] };
    const [lng, lat] = geometry.coordinates;
    const layer = feature.layer.id;
    if (layer === LAYERS.cluster) {
      const source = map.getSource("events") as unknown as {
        getClusterExpansionZoom: (id: number) => Promise<number>;
        getClusterLeaves: (id: number, limit: number, offset: number) => Promise<{ properties: { index: number; stack: string } }[]>;
      };
      const clusterId = Number(feature.properties?.cluster_id);
      const [target, leaves] = await Promise.all([source.getClusterExpansionZoom(clusterId), source.getClusterLeaves(clusterId, 200, 0)]);
      // Mêmes coordonnées (ou zoom maximal atteint) : liste de choix, jamais de boucle de zoom
      if (shouldListCluster(leaves.map((l) => l.properties.stack), target, map.getZoom(), CLUSTER_MAX_ZOOM)) {
        const all = data?.points ?? [];
        setSelected(null);
        setStack({ lng, lat, points: leaves.map((l) => all[l.properties.index]).filter(Boolean) });
      } else {
        setStack(null);
        map.easeTo({ center: [lng, lat], zoom: target + 0.5, duration: 400 });
      }
    } else if (layer === LAYERS.serverCluster) {
      map.easeTo({ center: [lng, lat], zoom: map.getZoom() + 2, duration: 400 });
    } else if (layer === LAYERS.point) {
      const same = stacks.get(String(feature.properties?.stack)) ?? [];
      if (same.length > 1) {
        setSelected(null);
        setStack({ lng, lat, points: same });
      } else {
        setStack(null);
        setSelected({ eventId: Number(feature.properties?.eventId), lng, lat });
      }
    }
  };

  if (!supported || failed) {
    return (
      <div
        role="status"
        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface p-6 text-center ${className}`}
        data-cy="map-unavailable"
      >
        <MapPinOff className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
        <p className="text-sm font-medium text-ink">La carte n'est pas disponible.</p>
        <p className="max-w-sm text-xs text-ink-muted">
          {supported
            ? "Le fond de carte n'a pas pu être chargé."
            : "Votre navigateur ne permet pas l'affichage de la carte (WebGL indisponible)."}{" "}
          La liste des résultats reste utilisable.
        </p>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-line bg-gray-100 ${className}`} data-cy="discovery-map">
      <Map
        ref={mapRef}
        initialViewState={initialViewState}
        mapStyle={MAP_STYLE_URL}
        attributionControl={false}
        cooperativeGestures={coarse}
        locale={{
          "CooperativeGesturesHandler.MobileHelpText": "Utilisez deux doigts pour déplacer la carte",
          "CooperativeGesturesHandler.WindowsHelpText": "Utilisez Ctrl + molette pour zoomer la carte",
          "CooperativeGesturesHandler.MacHelpText": "Utilisez ⌘ + molette pour zoomer la carte",
        }}
        style={{ width: "100%", height: "100%" }}
        cursor={cursor}
        interactiveLayerIds={[LAYERS.cluster, LAYERS.point, LAYERS.serverCluster]}
        onLoad={() => {
          loadedRef.current = true;
          setZoom(mapRef.current?.getZoom() ?? DEFAULT_ZOOM);
        }}
        onError={() => {
          // Erreur de style ou de tuiles avant le premier rendu : la liste prend le relais
          if (!loadedRef.current) setFailed(true);
        }}
        onClick={onClick}
        onMouseEnter={() => setCursor("pointer")}
        onMouseLeave={() => setCursor("")}
        onZoomEnd={(event) => setZoom(event.target.getZoom())}
        onMoveEnd={(event) => {
          // Seul un déplacement de l'utilisateur propose la recherche par zone
          if ((event as unknown as { originalEvent?: unknown }).originalEvent) setDirty(true);
        }}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <FullscreenControl position="top-right" />

        {radius && (
          <Source id="radius" type="geojson" data={radius}>
            <Layer id="radius-fill" type="fill" paint={{ "fill-color": MAP_COLORS.event, "fill-opacity": 0.07 }} />
            <Layer id="radius-line" type="line" paint={{ "line-color": MAP_COLORS.event, "line-width": 1.5, "line-dasharray": [2, 2] }} />
          </Source>
        )}

        <Source id="events" type="geojson" data={geojson} cluster clusterMaxZoom={CLUSTER_MAX_ZOOM} clusterRadius={50}>
          <Layer
            id={LAYERS.cluster}
            type="circle"
            filter={["has", "point_count"]}
            paint={{
              "circle-color": MAP_COLORS.event,
              "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
              "circle-stroke-width": 3,
              "circle-stroke-color": MAP_COLORS.halo,
            }}
          />
          <Layer
            id="cluster-count"
            type="symbol"
            filter={["has", "point_count"]}
            layout={{ "text-field": ["get", "point_count_abbreviated"], "text-font": MAP_FONT, "text-size": 13, "text-allow-overlap": true }}
            paint={{ "text-color": "#ffffff" }}
          />
          <Layer
            id={LAYERS.point}
            type="circle"
            filter={["!", ["has", "point_count"]]}
            paint={{
              "circle-color": ["match", ["get", "kind"], "mission", MAP_COLORS.mission, MAP_COLORS.event],
              "circle-radius": 8,
              "circle-stroke-width": 3,
              "circle-stroke-color": "#ffffff",
            }}
          />
          {/* Points superposés hors regroupement : nombre affiché sur le marqueur */}
          <Layer
            id="stack-count"
            type="symbol"
            filter={["all", ["!", ["has", "point_count"]], [">", ["get", "stackSize"], 1]]}
            layout={{
              "text-field": ["to-string", ["get", "stackSize"]],
              "text-font": MAP_FONT,
              "text-size": 11,
              "text-offset": [0.9, -0.9],
              "text-allow-overlap": true,
            }}
            paint={{ "text-color": "#ffffff", "text-halo-color": MAP_COLORS.event, "text-halo-width": 4 }}
          />
          <Layer
            id={HIGHLIGHT_LAYER}
            type="circle"
            filter={["all", ["!", ["has", "point_count"]], ["==", ["get", "eventId"], highlightEventId ?? -1]]}
            paint={{
              "circle-color": "rgba(0,0,0,0)",
              "circle-radius": 14,
              "circle-stroke-width": 3,
              "circle-stroke-color": MAP_COLORS.event,
            }}
          />
        </Source>

        {serverClusters.features.length > 0 && (
          <Source id="server-clusters" type="geojson" data={serverClusters}>
            <Layer
              id={LAYERS.serverCluster}
              type="circle"
              paint={{
                "circle-color": MAP_COLORS.event,
                "circle-radius": ["step", ["get", "count"], 16, 10, 20, 50, 26],
                "circle-stroke-width": 3,
                "circle-stroke-color": MAP_COLORS.halo,
              }}
            />
            <Layer
              id="server-cluster-count"
              type="symbol"
              layout={{ "text-field": ["to-string", ["get", "count"]], "text-font": MAP_FONT, "text-size": 13, "text-allow-overlap": true }}
              paint={{ "text-color": "#ffffff" }}
            />
          </Source>
        )}

        {stack && (
          <Popup
            longitude={stack.lng}
            latitude={stack.lat}
            anchor="bottom"
            offset={18}
            maxWidth="300px"
            closeButton
            closeOnClick={false}
            onClose={() => setStack(null)}
          >
            <StackList
              points={stack.points}
              onPreview={(p) => {
                setStack(null);
                setSelected({ eventId: p.eventId, lng: p.lng, lat: p.lat });
              }}
            />
          </Popup>
        )}

        {selected && (
          <Popup
            longitude={selected.lng}
            latitude={selected.lat}
            anchor="bottom"
            offset={14}
            maxWidth="280px"
            closeButton
            closeOnClick={false}
            onClose={() => setSelected(null)}
          >
            <div className="flex w-[240px] max-w-full flex-col gap-2" data-cy="map-preview">
              {preview.isLoading && <p className="p-2 text-sm text-ink-muted">Chargement…</p>}
              {preview.isError && <p className="p-2 text-sm text-red-700">Aperçu indisponible.</p>}
              {preview.data && <EventCard event={preview.data} variant="compact" />}
              <div className="flex flex-wrap gap-2">
                <Link to={`/event/${selected.eventId}`} className={buttonClasses({ variant: "primary", size: "sm" })}>
                  Voir la fiche
                </Link>
                <a
                  href={directionsUrl(selected.lat, selected.lng, coarse)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClasses({ variant: "secondary", size: "sm" })}
                >
                  <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                  Itinéraire
                  <span className="sr-only"> (s'ouvre dans une autre application ou un nouvel onglet)</span>
                </a>
              </div>
            </div>
          </Popup>
        )}
      </Map>

      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-col items-start gap-2">
        {dirty && (
          <Button
            variant="primary"
            size="sm"
            className="pointer-events-auto shadow-card"
            icon={<Search className="h-3.5 w-3.5" />}
            data-cy="search-area"
            onClick={() => {
              const b = mapRef.current?.getBounds();
              if (!b) return;
              onSearchArea(bboxString(b.getWest(), b.getSouth(), b.getEast(), b.getNorth()));
              setDirty(false);
            }}
          >
            Rechercher dans cette zone
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          className="pointer-events-auto shadow-card"
          icon={<LocateFixed className="h-3.5 w-3.5" />}
          onClick={recenter}
        >
          Recentrer
        </Button>
      </div>

      {isFetching && (
        <span className="absolute right-14 top-3 z-10 rounded-full bg-surface px-2.5 py-1 text-xs text-ink-muted shadow-card" role="status">
          Mise à jour…
        </span>
      )}
      {isError && (
        <p role="alert" className="absolute inset-x-3 bottom-8 z-10 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200">
          Les points de la carte n'ont pas pu être chargés. La liste reste disponible.
        </p>
      )}
      {data && data.unlocated > 0 && (
        <p className="absolute bottom-8 left-3 z-10 rounded-full bg-surface/95 px-2.5 py-1 text-xs text-ink-muted shadow-card">
          {data.unlocated} résultat{data.unlocated > 1 ? "s" : ""} non localisable{data.unlocated > 1 ? "s" : ""} sur la carte
        </p>
      )}
      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-3 bg-white/85 px-2 py-0.5 text-[10px] text-ink-muted">
        <p>
          {MAP_ATTRIBUTIONS.map((a, i) => (
            <span key={a.label}>
              {i > 0 && " · "}
              <a href={a.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
                {a.label}
              </a>
            </span>
          ))}
        </p>
        <p>{MAP_PRIVACY_NOTICE}</p>
      </div>
    </div>
  );
};

/**
 * Choix parmi des résultats au même endroit : titre, date, association, accès à la fiche.
 * Liste de liens ordinaires (clavier, lecteur d'écran) ; le focus est placé sur son titre à l'ouverture.
 */
function StackList({ points, onPreview }: { points: MapPoint[]; onPreview: (p: MapPoint) => void }) {
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const sorted = sortStack(points);
  return (
    <div className="flex w-65 max-w-full flex-col gap-2" data-cy="map-stack">
      <h3 ref={titleRef} tabIndex={-1} className="pr-6 text-sm font-semibold text-ink outline-none">
        {points.length} résultats à cet endroit
      </h3>
      <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1" aria-label="Résultats à cet endroit">
        {sorted.map((p) => (
          <li key={`${p.kind}:${p.eventId}:${p.name}`} className="rounded-lg border border-line p-2" data-cy="map-stack-item">
            <Link to={`/event/${p.eventId}`} className="block text-sm font-medium text-ink underline-offset-2 hover:underline">
              {p.name}
              {p.demo && <Badge className="ml-2">Démo</Badge>}
            </Link>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {formatCardDates(p.start ?? null, null)}
            </p>
            {p.organizationName && <p className="text-xs text-ink-muted">{p.organizationName}</p>}
            <button type="button" className="mt-1 text-xs font-medium text-primary underline-offset-2 hover:underline" onClick={() => onPreview(p)}>
              Aperçu<span className="sr-only"> : {p.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default DiscoveryMap;
