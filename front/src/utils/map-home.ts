/** Zone affichée par défaut sur la carte, sans critère de lieu dans la recherche. */
export interface MapHome {
  lat: number;
  lng: number;
  radiusKm: number;
  label: string;
}

/**
 * Ordre retenu : 1) lieu ou zone de la recherche en cours (géré par la carte), 2) lieu principal
 * enregistré dans « Mes lieux » (ville ou code postal, coordonnées arrondies), sinon le premier
 * lieu, 3) aucun : vue d'ensemble de la France. La dernière zone de recherche n'est jamais
 * mémorisée (préférence « mémoriser les filtres » : sans lieu ni coordonnées). Aucun GPS ici.
 */
export function preferredMapHome(
  places: readonly { lat: number; lng: number; radiusKm: number; label: string; isPrimary: boolean }[] | undefined,
): MapHome | null {
  if (!places || places.length === 0) return null;
  const place = places.find((p) => p.isPrimary) ?? places[0];
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  return { lat: place.lat, lng: place.lng, radiusKm: place.radiusKm, label: place.label };
}
