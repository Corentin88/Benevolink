import { useId, useState } from "react";
import { LocateFixed, MapPin, X } from "lucide-react";
import { DiscoveryApi } from "../../services/api/Discovery.api";
import { useGeoSearch } from "../../services/hooks/use-discovery.service";
import { useDebounced } from "../../services/hooks/use-debounced";
import { useMyPlaces } from "../../services/hooks/use-personal-space.service";
import { roundCoord } from "../../utils/search-criteria";

export interface PlaceValue {
  label: string;
  lat: number;
  lng: number;
}

interface PlaceFieldProps {
  value: PlaceValue | null;
  onChange: (place: PlaceValue | null) => void;
  className?: string;
  label?: string;
}

/**
 * Choix d'un lieu : autocomplétion (≥ 3 caractères, 350 ms), « Me localiser » sur action explicite,
 * lieux préférés du compte. La position exacte n'est jamais conservée : arrondie à ≈ 1 km.
 */
const PlaceField = ({ value, onChange, className = "", label = "Lieu" }: PlaceFieldProps) => {
  const uid = useId();
  const [text, setText] = useState(value?.label ?? "");
  const [prevLabel, setPrevLabel] = useState(value?.label ?? "");
  const [open, setOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  if ((value?.label ?? "") !== prevLabel) {
    setPrevLabel(value?.label ?? "");
    setText(value?.label ?? "");
  }

  const query = useDebounced(text.trim());
  const typing = text.trim() !== (value?.label ?? "");
  const geo = useGeoSearch(typing ? query : "");
  const places = useMyPlaces();
  const results = typing && text.trim().length >= 3 ? (geo.data?.results ?? []) : [];

  const select = (place: PlaceValue) => {
    setMessage("");
    setOpen(false);
    onChange({ label: place.label, lat: roundCoord(place.lat), lng: roundCoord(place.lng) });
  };

  const locate = () => {
    setMessage("");
    if (!("geolocation" in navigator)) {
      setMessage("La localisation n'est pas disponible sur cet appareil.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        let name = "Ma position";
        try {
          const found = await DiscoveryApi.geoReverse(latitude, longitude);
          if (found?.city || found?.label) name = found.city || found.label;
        } catch {
          /* libellé générique : les coordonnées arrondies suffisent */
        }
        setLocating(false);
        select({ label: name, lat: latitude, lng: longitude });
      },
      (error) => {
        setLocating(false);
        setMessage(
          error.code === error.PERMISSION_DENIED
            ? "Localisation refusée. Saisissez une ville ou un code postal."
            : "Position introuvable. Saisissez une ville ou un code postal.",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
    );
  };

  return (
    <div className={`relative ${className}`}>
      <label htmlFor={`${uid}-input`} className="sr-only">
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" aria-hidden="true" />
          <input
            id={`${uid}-input`}
            type="text"
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls={`${uid}-list`}
            aria-autocomplete="list"
            autoComplete="off"
            placeholder="Ville ou code postal"
            value={text}
            data-cy="place-input"
            onChange={(event) => {
              setText(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
              if (event.key === "Enter" && open && results[0]) {
                event.preventDefault();
                select(results[0]);
              }
            }}
            className="h-10 w-full rounded-xl border border-line-strong bg-surface pl-9 pr-9 text-sm text-ink placeholder:text-ink-subtle transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          {(value || text) && (
            <button
              type="button"
              aria-label="Effacer le lieu"
              onClick={() => {
                setText("");
                setMessage("");
                onChange(null);
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-subtle hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={locate}
          disabled={locating}
          className="ds-motion inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium text-ink-muted hover:border-gray-400 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60"
        >
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">{locating ? "Localisation…" : "Me localiser"}</span>
          <span className="sr-only sm:hidden">Me localiser</span>
        </button>
      </div>

      {open && results.length > 0 && (
        <ul
          id={`${uid}-list`}
          role="listbox"
          aria-label="Lieux proposés"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-card"
        >
          {results.map((r) => (
            <li key={`${r.label}-${r.lat}-${r.lng}`} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select({ label: r.city || r.label, lat: r.lat, lng: r.lng })}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-gray-50 focus-visible:bg-brand-50 focus-visible:outline-none"
              >
                <MapPin className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden="true" />
                <span className="truncate">{r.label}</span>
              </button>
            </li>
          ))}
          {geo.data?.degraded && <li className="px-3 py-1.5 text-xs text-ink-subtle">Résultats approximatifs : service de localisation indisponible.</li>}
        </ul>
      )}

      {places.data && places.data.length > 0 && !value && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Mes lieux">
          {places.data.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => select({ label: p.name || p.label, lat: p.lat, lng: p.lng })}
                className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                {p.name || p.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {message && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {message}
        </p>
      )}
    </div>
  );
};

export default PlaceField;
