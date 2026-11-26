import { useEffect } from "react";

/**
 * Avertit avant de fermer ou recharger l'onglet quand des images choisies n'ont pas encore été
 * envoyées (elles n'existent que dans le navigateur : rien n'est à nettoyer côté serveur).
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}
