import { LogOut } from "lucide-react";
import { useLogout } from "../../services/hooks/use-auth.service";

/**
 * Bouton de déconnexion commun à tous les espaces authentifiés.
 * Le menu qui le contient se ferme de lui-même au changement de page
 * (redirection vers l'accueil après déconnexion).
 */
const LogoutButton = ({ className = "" }: { className?: string }) => {
  const { mutate: logout, isPending } = useLogout();

  return (
    <button
      type="button"
      data-cy="logout-button"
      disabled={isPending}
      aria-busy={isPending || undefined}
      onClick={() => logout()}
      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm font-medium text-red-700 hover:bg-red-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-60 ${className}`}
    >
      {isPending ? (
        <span className="loading loading-spinner loading-xs" aria-hidden="true" />
      ) : (
        <LogOut className="w-4 h-4" aria-hidden="true" />
      )}
      {isPending ? "Déconnexion…" : "Se déconnecter"}
    </button>
  );
};

export default LogoutButton;
