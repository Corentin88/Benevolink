import { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "react-router";
import { MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import ConfirmDialog from "../ui/ConfirmDialog";
import LoadingState from "../ui/LoadingState";
import SectionHeader from "../ui/SectionHeader";
import { DiscoveryApi } from "../../services/api/Discovery.api";
import { useMyPlaces, usePlaceActions } from "../../services/hooks/use-personal-space.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { GeoResult, UserPlace } from "../../interfaces/Discovery";

export const MAX_PLACES = 5;
const RADIUS_OPTIONS = [5, 10, 20, 50, 100];
const inputClass = "input input-bordered w-full bg-surface text-ink";

/** Commune choisie par autocomplétion (libellé + position approximative). */
interface Commune {
  label: string;
  lat: number;
  lng: number;
}

/** Recherche de commune : débounce 350 ms, requête obsolète annulée, résultats cliquables au clavier. */
const CommuneField = ({ value, onSelect }: { value: Commune | null; onSelect: (commune: Commune | null) => void }) => {
  const [text, setText] = useState(value?.label ?? "");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [degraded, setDegraded] = useState(false);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const listId = useId();
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = text.trim();
    // Libellé déjà choisi ou saisie trop courte : aucune requête
    if (q.length < 3 || q === value?.label) return;
    const timer = setTimeout(async () => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setSearching(true);
      setFailed(false);
      try {
        const response = await DiscoveryApi.geoSearch(q, current.signal);
        if (current.signal.aborted) return;
        setResults(response.results);
        setDegraded(response.degraded);
      } catch {
        if (!current.signal.aborted) setFailed(true);
      } finally {
        if (!current.signal.aborted) setSearching(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.current?.abort();
    };
  }, [text, value?.label]);

  const shown = text.trim().length >= 3 && text.trim() !== value?.label ? results : [];

  return (
    <div>
      <label className="block">
        <span className="block text-sm font-medium text-ink mb-1">Commune</span>
        <input
          className={inputClass}
          value={text}
          autoComplete="off"
          aria-describedby={`${listId}-help`}
          placeholder="Tapez au moins 3 lettres"
          onChange={(e) => {
            setText(e.target.value);
            if (value) onSelect(null);
          }}
        />
      </label>
      <p id={`${listId}-help`} className="text-xs text-ink-subtle mt-1" aria-live="polite">
        {searching
          ? "Recherche…"
          : failed
            ? "Recherche indisponible pour le moment. Réessayez dans un instant."
            : value
              ? "Commune sélectionnée."
              : text.trim().length >= 3 && shown.length === 0
                ? "Aucune commune trouvée."
                : degraded
                  ? "Service de recherche dégradé : seules les communes déjà connues sont proposées."
                  : "Choisissez une commune dans la liste."}
      </p>
      {shown.length > 0 && (
        <ul className="mt-2 rounded-xl border border-line divide-y divide-line overflow-hidden" aria-label="Communes proposées">
          {shown.map((result) => (
            <li key={`${result.label}-${result.postcode}-${result.lat}`}>
              <button
                type="button"
                className="w-full text-left px-3 py-2 text-sm text-ink hover:bg-brand-50 focus-visible:outline-none focus-visible:bg-brand-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
                onClick={() => {
                  const label = result.postcode ? `${result.city} (${result.postcode})` : result.city || result.label;
                  onSelect({ label, lat: result.lat, lng: result.lng });
                  setText(label);
                  setResults([]);
                }}
              >
                {result.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface PlaceFormProps {
  place: UserPlace | null;
  hasPrimary: boolean;
  onDone: () => void;
}

const PlaceForm = ({ place, hasPrimary, onDone }: PlaceFormProps) => {
  const actions = usePlaceActions();
  const [name, setName] = useState(place?.name ?? "");
  const [commune, setCommune] = useState<Commune | null>(
    place ? { label: place.label, lat: place.lat, lng: place.lng } : null,
  );
  const [radiusKm, setRadiusKm] = useState(place?.radiusKm ?? 20);
  const [isPrimary, setIsPrimary] = useState(place?.isPrimary ?? !hasPrimary);
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = place ? actions.update : actions.create;
  const limitReached = !place && getApiErrorCode(actions.create.error) === "PLACE_LIMIT";

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setFormError("Donnez un nom à ce lieu (ex. Domicile, Travail).");
    if (!commune) return setFormError("Choisissez une commune dans la liste proposée.");
    setFormError(null);
    const body = { name: name.trim(), label: commune.label, lat: commune.lat, lng: commune.lng, radiusKm, isPrimary };
    if (place) actions.update.mutate({ id: place.id, ...body }, { onSuccess: onDone });
    else actions.create.mutate(body, { onSuccess: onDone });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl bg-surface-muted p-4" aria-label={place ? "Modifier le lieu" : "Ajouter un lieu"}>
      <label className="block">
        <span className="block text-sm font-medium text-ink mb-1">Nom du lieu</span>
        <input className={inputClass} value={name} maxLength={40} placeholder="Ex. Domicile" onChange={(e) => setName(e.target.value)} />
      </label>
      <CommuneField value={commune} onSelect={setCommune} />
      <label className="block">
        <span className="block text-sm font-medium text-ink mb-1">Rayon de recherche</span>
        <select className="select select-bordered w-full bg-surface text-ink" value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))}>
          {RADIUS_OPTIONS.map((km) => (
            <option key={km} value={km}>
              {km} km
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
        <input
          type="checkbox"
          className="checkbox checkbox-sm checkbox-success mt-0.5"
          checked={isPrimary}
          onChange={(e) => setIsPrimary(e.target.checked)}
        />
        <span>
          Lieu principal
          <span className="block text-xs text-ink-muted">Utilisé pour l&apos;accueil et les recommandations. Un seul lieu principal.</span>
        </span>
      </label>
      {(formError || mutation.isError) && (
        <Alert>
          {formError ??
            (limitReached
              ? `Vous avez déjà ${MAX_PLACES} lieux. Supprimez-en un pour en ajouter un autre.`
              : getApiErrorMessage(mutation.error, "Impossible d'enregistrer ce lieu."))}
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={mutation.isPending}>
          Enregistrer
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Annuler
        </Button>
      </div>
    </form>
  );
};

/** « Mes lieux » (≤ 5) : positions approximatives et privées, jamais d'adresse exacte. */
const PlacesSection = () => {
  const { data: places, isLoading, isError, error, refetch } = useMyPlaces();
  const actions = usePlaceActions();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [toDelete, setToDelete] = useState<UserPlace | null>(null);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash === "#lieux" && places) document.getElementById("lieux")?.scrollIntoView({ block: "start" });
  }, [hash, places]);

  const count = places?.length ?? 0;
  const hasPrimary = places?.some((p) => p.isPrimary) ?? false;

  return (
    <Card elevated as="section" id="lieux" className="scroll-mt-20">
      <SectionHeader
        as="h2"
        className="!mb-4"
        title="Mes lieux"
        description={`Facultatif. ${count}/${MAX_PLACES} — pour trouver des événements près de chez vous.`}
      />
      <p className="text-xs text-ink-muted mb-4">
        Seule une position approximative (la commune) est enregistrée : jamais d&apos;adresse exacte. Vos lieux sont privés,
        aucun organisateur ni bénévole ne les voit.
      </p>

      {isLoading ? (
        <LoadingState label="Chargement de vos lieux…" className="py-6" />
      ) : isError || !places ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(error, "Impossible de charger vos lieux.")}</Alert>
          <Button variant="secondary" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {places.length === 0 && editing !== "new" && (
            <p className="text-sm text-ink-muted">Aucun lieu enregistré. Vous pouvez en ajouter un, ce n&apos;est pas obligatoire.</p>
          )}
          <ul className="space-y-2">
            {places.map((place) => (
              <li key={place.id}>
                {editing === place.id ? (
                  <PlaceForm place={place} hasPrimary={hasPrimary} onDone={() => setEditing(null)} />
                ) : (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3">
                    <MapPin className="w-4 h-4 text-brand-600 shrink-0" aria-hidden="true" />
                    <div className="flex-1 min-w-40">
                      <p className="text-sm font-medium text-ink break-words">
                        {place.name}
                        {place.isPrimary && (
                          <Badge tone="brand" className="ml-2 align-middle">
                            <Star className="w-3 h-3" aria-hidden="true" />
                            Principal
                          </Badge>
                        )}
                      </p>
                      <p className="text-xs text-ink-muted break-words">
                        {place.label} · rayon {place.radiusKm} km
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Modifier le lieu ${place.name}`}
                      icon={<Pencil className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => setEditing(place.id)}
                    >
                      Modifier
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Supprimer le lieu ${place.name}`}
                      icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => setToDelete(place)}
                    >
                      Supprimer
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {editing === "new" ? (
            <PlaceForm place={null} hasPrimary={hasPrimary} onDone={() => setEditing(null)} />
          ) : count >= MAX_PLACES ? (
            <p className="text-sm text-ink-muted" role="status">
              Limite de {MAX_PLACES} lieux atteinte : supprimez-en un pour en ajouter un autre.
            </p>
          ) : (
            <Button variant="secondary" icon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => setEditing("new")}>
              Ajouter un lieu
            </Button>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Supprimer ce lieu ?"
        message={toDelete ? `« ${toDelete.name} » sera retiré de vos lieux.` : undefined}
        confirmLabel="Supprimer"
        tone="danger"
        loading={actions.remove.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={() => toDelete && actions.remove.mutate(toDelete.id, { onSettled: () => setToDelete(null) })}
      />
      {actions.remove.isError && <Alert className="mt-3">{getApiErrorMessage(actions.remove.error, "Suppression impossible.")}</Alert>}
    </Card>
  );
};

export default PlacesSection;
