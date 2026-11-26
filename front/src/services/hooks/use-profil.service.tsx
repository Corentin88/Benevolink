import { useQuery } from "@tanstack/react-query";
import { ProfileApi } from "../api/Profile.api";
import type { Profil } from "../../interfaces/Profil";
import { useAuthStore } from "../../store/auth.store";

/**
 * Profil du compte connecté. Cache unique partagé (barre de navigation, tableau de bord, page
 * profil) : une seule requête ; rechargé après modification du profil ou de la photo
 * (invalidation de ["profil"]). Clé liée au compte : jamais le profil d'une session précédente.
 */
export function useProfil(enabled: boolean = true) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const hasToken = useAuthStore((state) => !!state.accessToken);
  return useQuery<Profil>({
    queryKey: ["profil", "me", userId],
    queryFn: () => ProfileApi.getMyProfile(),
    enabled: enabled && userId !== null && hasToken,
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
