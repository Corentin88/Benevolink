/**
 * Points de carte superposés : plusieurs événements (ou missions) aux MÊMES coordonnées
 * (associations différentes au même lieu, même lieu à des dates différentes). Le regroupement
 * MapLibre ne peut pas les séparer en zoomant : la carte propose alors une liste de choix.
 */

/** Précision du regroupement : 5 décimales ≈ 1 m (les adresses sont stockées à cette échelle). */
export const STACK_PRECISION = 5;

export interface StackablePoint {
  lat: number;
  lng: number;
}

export const stackKey = (p: StackablePoint) => `${p.lat.toFixed(STACK_PRECISION)}:${p.lng.toFixed(STACK_PRECISION)}`;

/** Points regroupés par coordonnées identiques, dans l'ordre d'arrivée. */
export function groupStacks<T extends StackablePoint>(points: T[]): Map<string, T[]> {
  const stacks = new Map<string, T[]>();
  for (const p of points) {
    const key = stackKey(p);
    const list = stacks.get(key);
    if (list) list.push(p);
    else stacks.set(key, [p]);
  }
  return stacks;
}

/**
 * Un groupe de la carte doit-il s'ouvrir en LISTE plutôt que zoomer ?
 * - tous ses points ont les mêmes coordonnées (zoomer ne les séparerait jamais) ;
 * - ou le zoom d'éclatement n'avance plus (zoom maximal atteint : pas de boucle de zoom).
 */
export function shouldListCluster(keys: string[], expansionZoom: number, currentZoom: number, maxZoom: number): boolean {
  if (keys.length > 1 && new Set(keys).size === 1) return true;
  return expansionZoom > maxZoom || expansionZoom <= currentZoom + 0.01;
}

/** Tri de la liste : date croissante (sans date en dernier), puis nom. */
export function sortStack<T extends { start?: string | null; name: string }>(points: T[]): T[] {
  return [...points].sort((a, b) => {
    const ta = a.start ? Date.parse(a.start) : Number.POSITIVE_INFINITY;
    const tb = b.start ? Date.parse(b.start) : Number.POSITIVE_INFINITY;
    return ta - tb || a.name.localeCompare(b.name, "fr");
  });
}
