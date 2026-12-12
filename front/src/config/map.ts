/**
 * Configuration de la carte (lot 8). Le style vectoriel est configurable : `VITE_MAP_STYLE_URL`.
 * Défaut : OpenFreeMap « Positron » (sobre, adapté aux marqueurs verts). Voir docs/cartographie/.
 */
export const MAP_STYLES = {
  positron: "https://tiles.openfreemap.org/styles/positron",
  liberty: "https://tiles.openfreemap.org/styles/liberty",
} as const;

const configured = (import.meta.env?.VITE_MAP_STYLE_URL as string | undefined)?.trim();
export const MAP_STYLE_URL: string = configured || MAP_STYLES.positron;

/** Police des étiquettes de cluster : doit exister dans le jeu de glyphes du style. */
export const MAP_FONT: string[] = ["Noto Sans Regular"];

/** Vue par défaut : France métropolitaine. */
export const DEFAULT_CENTER: [number, number] = [2.5, 46.6];
export const DEFAULT_ZOOM = 5;

export const MAP_COLORS = {
  event: "#166534",
  mission: "#b45309",
  halo: "#DCFCE7",
} as const;

/** Mentions affichées en permanence sur la carte (licences ODbL / OpenMapTiles). */
export const MAP_ATTRIBUTIONS = [
  { label: "OpenFreeMap", href: "https://openfreemap.org" },
  { label: "© OpenMapTiles", href: "https://www.openmaptiles.org/" },
  { label: "Données © contributeurs OpenStreetMap", href: "https://www.openstreetmap.org/copyright" },
] as const;

export const MAP_PRIVACY_NOTICE = "Le fournisseur de fonds de carte reçoit votre adresse IP et la zone consultée.";

/** Zoom initial selon le rayon de recherche (km). */
export function zoomForRadius(radiusKm: number | undefined): number {
  if (!radiusKm) return 10;
  if (radiusKm <= 5) return 11.5;
  if (radiusKm <= 10) return 10.5;
  if (radiusKm <= 20) return 9.5;
  if (radiusKm <= 50) return 8.2;
  if (radiusKm <= 100) return 7.2;
  return 6.2;
}

/** WebGL est nécessaire à MapLibre : détection sans effet de bord. */
export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}
