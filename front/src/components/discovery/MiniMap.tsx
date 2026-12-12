import "maplibre-gl/dist/maplibre-gl.css";
import { useState } from "react";
import { Map, Marker } from "@vis.gl/react-maplibre";
import { MAP_ATTRIBUTIONS, MAP_COLORS, MAP_STYLE_URL, webglAvailable } from "../../config/map";

/** Mini-carte statique d'une fiche : non interactive, un seul repère. Chargée à la demande. */
const MiniMap = ({ lat, lng, label, className = "" }: { lat: number; lng: number; label: string; className?: string }) => {
  const [supported] = useState(() => webglAvailable());
  const [failed, setFailed] = useState(false);
  if (!supported || failed) return null;
  return (
    <div className={`relative overflow-hidden rounded-xl border border-line bg-gray-100 ${className}`}>
      <div className="absolute inset-0" role="img" aria-label={`Carte : ${label}`}>
        <Map
          initialViewState={{ longitude: lng, latitude: lat, zoom: 14 }}
          mapStyle={MAP_STYLE_URL}
          interactive={false}
          attributionControl={false}
          style={{ width: "100%", height: "100%" }}
          onError={() => setFailed(true)}
        >
          <Marker longitude={lng} latitude={lat} color={MAP_COLORS.event} />
        </Map>
      </div>
      <p className="absolute inset-x-0 bottom-0 bg-white/85 px-2 py-0.5 text-[10px] text-ink-muted">
        {MAP_ATTRIBUTIONS.map((a, i) => (
          <span key={a.label}>
            {i > 0 && " · "}
            <a href={a.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              {a.label}
            </a>
          </span>
        ))}
      </p>
    </div>
  );
};

export default MiniMap;
