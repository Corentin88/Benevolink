/** Géométrie de la carte (lot 8). Fonctions pures. */

const EARTH_RADIUS_KM = 6371.0088;

/** Anneau fermé [lng, lat] approchant un cercle géodésique de `radiusKm` autour d'un centre. */
export function circleRing(lat: number, lng: number, radiusKm: number, steps = 64): [number, number][] {
  const d = radiusKm / EARTH_RADIUS_KM;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const bearing = (2 * Math.PI * i) / steps;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing));
    const lng2 =
      lng1 +
      Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    ring.push([((((lng2 * 180) / Math.PI + 540) % 360) - 180), (lat2 * 180) / Math.PI]);
  }
  ring.push(ring[0]);
  return ring;
}

/** Polygone GeoJSON du cercle de rayon. */
export function circlePolygon(lat: number, lng: number, radiusKm: number, steps = 64) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Polygon" as const, coordinates: [circleRing(lat, lng, radiusKm, steps)] },
  };
}

/** Distance orthodromique (km). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** `minLng,minLat,maxLng,maxLat` arrondi à 3 décimales (≈ 100 m). */
export function bboxString(west: number, south: number, east: number, north: number): string {
  const r = (n: number) => (Math.round(n * 1000) / 1000).toFixed(3);
  return [west, south, east, north].map(r).join(",");
}

/** Lecture d'une `bbox` ; null si invalide. */
export function parseBbox(bbox: string | undefined): [number, number, number, number] | null {
  if (!bbox) return null;
  const parts = bbox.split(",").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return parts as [number, number, number, number];
}

/** Zoom serveur à envoyer (entier 1..18). */
export function clampZoom(zoom: number): number {
  return Math.min(18, Math.max(1, Math.round(zoom)));
}

/** Itinéraire externe : OpenStreetMap (ordinateur) ou schéma `geo:` (mobile). */
export function directionsUrl(lat: number, lng: number, mobile: boolean): string {
  const la = lat.toFixed(5);
  const ln = lng.toFixed(5);
  return mobile ? `geo:${la},${ln}?q=${la},${ln}` : `https://www.openstreetmap.org/directions?to=${la}%2C${ln}`;
}
