/** Racines des clés de cache événements : toute écriture rafraîchit listes et fiches. */
const EVENT_KEY_ROOTS = ["event", "events", "homePage", "page"];

/**
 * Requête à rafraîchir après une écriture sur un événement. Après la suppression d'un brouillon,
 * sa fiche (`["event", id, …]`), encore affichée le temps de la navigation, n'est pas relue :
 * l'API répondrait 404 et l'intercepteur redirigerait vers la page 404.
 */
export function refreshedAfterEventWrite(queryKey: readonly unknown[], deletedId?: number): boolean {
  if (!EVENT_KEY_ROOTS.includes(String(queryKey[0]))) return false;
  return !(deletedId !== undefined && queryKey[0] === "event" && Number(queryKey[1]) === deletedId);
}
