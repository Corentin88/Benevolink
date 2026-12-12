/**
 * Lit le jeton `?token=` d'un lien reçu par e-mail et le retire immédiatement de l'URL
 * (historique, partage d'écran, en-tête Referer des requêtes suivantes).
 *
 * Appelé dans l'initialiseur d'un `useState` : le nettoyage a lieu pendant le premier rendu,
 * avant tout effet ou appel réseau de la page. `history.state` est conservé pour que
 * React Router garde sa position dans l'historique. Le jeton n'est jamais journalisé.
 */
export const consumeUrlToken = (): string | null => {
  const url = new URL(window.location.href);
  const token = url.searchParams.get("token");
  if (url.search) {
    window.history.replaceState(window.history.state, "", url.pathname + url.hash);
  }
  return token || null;
};
