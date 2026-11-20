/**
 * Calculs géographiques purs (lot 8, 6.5 / 6.15) : présélection rectangulaire (index SQL sur
 * latitude/longitude) puis distance sphérique exacte (haversine, vol d'oiseau). Aucune dépendance.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export interface BBox {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

const EARTH_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** Distance à vol d'oiseau en kilomètres. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Rectangle englobant un cercle (présélection SQL). Légèrement élargi : la distance exacte est
 * recalculée ensuite, le rectangle ne doit jamais exclure un point du cercle.
 */
export function boundingBox(center: LatLng, radiusKm: number): BBox {
  const dLat = (radiusKm / EARTH_KM) * (180 / Math.PI) * 1.001;
  const cos = Math.max(Math.cos(rad(center.lat)), 0.01);
  const dLng = Math.min(180, dLat / cos);
  return {
    minLat: Math.max(-90, center.lat - dLat),
    maxLat: Math.min(90, center.lat + dLat),
    minLng: Math.max(-180, center.lng - dLng),
    maxLng: Math.min(180, center.lng + dLng),
  };
}

export function inBBox(p: LatLng, b: BBox): boolean {
  return (
    p.lat >= b.minLat &&
    p.lat <= b.maxLat &&
    p.lng >= b.minLng &&
    p.lng <= b.maxLng
  );
}

/** Coordonnées arrondies (confidentialité : jamais de GPS exact stocké, journalisé ou partagé). */
export function roundCoord(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/** `minLng,minLat,maxLng,maxLat` → BBox validée, ou null. */
export function parseBBox(raw: string): BBox | null {
  const parts = raw.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [minLng, minLat, maxLng, maxLat] = parts;
  if (!isValidLatLng(minLat, minLng) || !isValidLatLng(maxLat, maxLng))
    return null;
  if (minLat >= maxLat || minLng >= maxLng) return null;
  return { minLat, minLng, maxLat, maxLng };
}

/** Distance d'un point au centre, arrondie à 0,1 km ; null si l'un des deux manque. */
export function distanceFrom(
  center: LatLng | null,
  p: LatLng | null,
): number | null {
  if (!center || !p) return null;
  return Math.round(haversineKm(center, p) * 10) / 10;
}
