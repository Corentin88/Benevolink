import { MapContainer, Marker, TileLayer, useMap, Tooltip } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import "leaflet/dist/leaflet.css";
import EventCard from "../../components/EventCard";
import { useRef, useState, useEffect } from "react";
import type { IEvent } from "../../interfaces/Event";
import { useAuthStore } from "../../store/auth.store";
import { useMapEvents } from "../../services/hooks/use-event.service";
import { useProfil } from "../../services/hooks/use-profil.service";
import { Icon, divIcon, point } from "leaflet"; // ← on utilise ces imports, pas "L"

// Icône marker personnalisée
const customIcon = new Icon({
  iconUrl: "https://cdn-icons-png.flaticon.com/512/447/447031.png",
  iconSize: [38, 38],
});

// Icône cluster personnalisée — couleur selon le nombre d'events
const createClusterIcon = (cluster: { getChildCount(): number }) => {
  const count = cluster.getChildCount();

  let size = 40;
  let color = "#16a34a"; // vert — moins de 10

  if (count >= 10 && count < 50) {
    size = 50;
    color = "#ca8a04"; // jaune — entre 10 et 50
  } else if (count >= 50) {
    size = 60;
    color = "#dc2626"; // rouge — 50 et plus
  }

  return divIcon({
    html: `
      <div style="
        width: ${size}px;
        height: ${size}px;
        background-color: ${color};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        font-weight: bold;
        font-size: 14px;
        border: 3px solid white;
        box-shadow: 0 2px 6px rgba(0,0,0,0.3);
      ">
        ${count}
      </div>
    `,
    className: "",
    iconSize: point(size, size, true), // ← point() pas L.point()
  });
};

// ── Zoom vers le profil user, une seule fois au montage ──────────────────────
function MapController({ userCoords }: { userCoords: [number, number] | null }) {
  const map = useMap();
  const hasFlown = useRef(false);

  useEffect(() => {
    if (hasFlown.current) return;
    if (userCoords) {
      map.flyTo(userCoords, 10, { duration: 1.5 });
      hasFlown.current = true;
    }
  }, [userCoords, map]);

  return null;
}

// ── Composant principal ───────────────────────────────────────────────────────
export default function GeoCodingLocation() {
  const user = useAuthStore((state) => state.user);
  const { data: events = [], isLoading } = useMapEvents();
  const { data: profil } = useProfil(!!user);

  const userCoords: [number, number] | null =
    profil?.address?.latitude && profil?.address?.longitude
      ? [profil.address.latitude, profil.address.longitude]
      : null;

  const [selectedEvent, setSelectedEvent] = useState<IEvent | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setSelectedEvent(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="w-full flex justify-center">
      <div className="md:w-4/5 w-full">

        <div className="flex items-center justify-between m-4">
          <h1 className="text-2xl font-bold text-black">Événements à venir</h1>
          {isLoading ? (
            <span className="text-sm text-gray-400 animate-pulse">
              Chargement…
            </span>
          ) : (
            <span className="text-sm text-gray-500">
              {events.length} événement{events.length > 1 ? "s" : ""}
            </span>
          )}
        </div>

        <div className="shadow-lg shadow-black/20 rounded-lg relative">
          <MapContainer
            center={[46.603354, 1.888334]}
            zoom={6}
            scrollWheelZoom={true}
            className="h-[600px] w-full rounded-lg"
          >
            <TileLayer
              attribution="&copy; OpenStreetMap contributors"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            <MapController userCoords={userCoords} />

            <MarkerClusterGroup
              chunkedLoading
              showCoverageOnHover={false}
              maxClusterRadius={60}
              spiderfyOnMaxZoom={true}
              zoomToBoundsOnClick={true}
              spiderfyDistanceMultiplier={2}
              iconCreateFunction={createClusterIcon}
            >
              {events
                .filter(
                  (event) =>
                    event.address?.latitude != null &&
                    event.address?.longitude != null
                )
                .map((event) => (
                  <Marker
                    key={event.id}
                    position={[event.address.latitude!, event.address.longitude!]}
                    icon={customIcon}
                    eventHandlers={{ click: () => setSelectedEvent(event) }}
                  >
                    <Tooltip direction="top" offset={[0, -38]}>
                      <div className="flex flex-col gap-1 min-w-32">
                        <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full w-fit">
                          {event.event_domain[0]}
                        </span>
                        <p className="font-bold text-black text-sm">
                          {event.name}
                        </p>
                        <p className="text-xs text-gray-500">
                          🏢 {event.organization_name}
                        </p>
                        <p className="text-xs text-gray-400">
                          📍 {event.address.city}
                        </p>
                      </div>
                    </Tooltip>
                  </Marker>
                ))}
            </MarkerClusterGroup>
          </MapContainer>

          {selectedEvent && (
            <div
              ref={cardRef}
              className="absolute top-1/2 md:left-1/3 left-1/2 transform -translate-x-1/2 -translate-y-1/2"
              style={{ zIndex: 1000 }}
            >
              <EventCard Events={selectedEvent} />
            </div>
          )}
        </div>

        {!user && (
          <p className="text-center text-sm text-gray-400 mt-3">
            Connectez-vous pour zoomer automatiquement sur votre zone.
          </p>
        )}
      </div>
    </div>
  );
}
