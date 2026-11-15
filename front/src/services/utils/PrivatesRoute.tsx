import { Navigate, Outlet } from "react-router";
import { useAuthStore } from "../../store/auth.store";
import { useRefreshToken } from "../hooks/use-auth.service";
import LoadingState from "../../components/ui/LoadingState";

interface PrivateRouteProps {
  allowedRoles?: string[];
}

export default function PrivateRoute({ allowedRoles }: PrivateRouteProps) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);

  const { refetch, isLoading, isError } = useRefreshToken();
  // Si on n'a pas de token, on essaie de le rafraîchir
  if (!accessToken && !isLoading && !isError) {
    refetch(); // déclenche le rafraîchissement
    return <LoadingState label="Vérification de la session…" className="min-h-[60vh]" />;
  }

  // Pendant le rafraîchissement, on affiche un loader
  if (isLoading) {
    return <LoadingState label="Vérification de la session…" className="min-h-[60vh]" />;
  }
  // Si le token est invalide ou qu'il n'y a toujours pas de token après refresh
  if (isError || !accessToken) {
    return <Navigate to="/login" replace />;
  }

  // Vérification des rôles
  if (allowedRoles && user?.role && !allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  // Tout est OK, on affiche la route protégée
  return <Outlet />;
}
