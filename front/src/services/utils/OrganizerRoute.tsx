import { Navigate, Outlet } from "react-router";
import LoadingState from "../../components/ui/LoadingState";
import { useAccount } from "../hooks/use-account.service";
import { useAuthStore } from "../../store/auth.store";

/**
 * Espace organisateur : réservé aux membres d'une association (propriétaire ou gestionnaire),
 * aux délégués d'événement (co-organisateur, principal délégué) et aux admins. À placer sous <PrivateRoute /> (session déjà vérifiée).
 * Confort d'interface uniquement : l'API vérifie les droits association par association.
 */
export default function OrganizerRoute() {
  const role = useAuthStore((state) => state.user?.role);
  const { data, isLoading, isError } = useAccount();

  if (role === "admin") return <Outlet />;
  if (isLoading) {
    return <LoadingState label="Chargement de votre espace…" className="min-h-[60vh]" />;
  }
  // Aucune association gérée : la page « Mes associations » propose d'en créer une
  if (isError || !(data?.isOrganizer || data?.hasEventDelegation)) return <Navigate to="/mes-associations" replace />;
  return <Outlet />;
}
