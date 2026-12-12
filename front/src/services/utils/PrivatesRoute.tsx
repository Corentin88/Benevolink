import { Navigate, Outlet, useLocation } from "react-router";
import { useAuthStore } from "../../store/auth.store";
import { useRefreshToken } from "../hooks/use-auth.service";
import LoadingState from "../../components/ui/LoadingState";

interface PrivateRouteProps {
  allowedRoles?: string[];
}

/**
 * Routes réservées aux comptes connectés.
 *  - Jeton en mémoire : la session est ouverte, on affiche la page (un jeton expiré est
 *    renouvelé par l'intercepteur Axios au premier 401).
 *  - Pas de jeton : on attend la fin de la restauration via le cookie avant de décider.
 *  - Restauration échouée : connexion, puis retour à la page demandée.
 * Confort d'interface uniquement : l'API vérifie chaque droit.
 */
export default function PrivateRoute({ allowedRoles }: PrivateRouteProps) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const signedOut = useAuthStore((state) => state.signedOut);
  const location = useLocation();
  const { isLoading } = useRefreshToken();

  if (!accessToken) {
    // Déconnexion volontaire depuis une page privée : accueil, pas d'invitation à se reconnecter
    if (signedOut) return <Navigate to="/" replace />;
    if (isLoading) return <LoadingState label="Vérification de la session…" className="min-h-[60vh]" />;
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  // Rôle insuffisant : accès refusé sans fermer la session
  if (allowedRoles && user?.role && !allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
