import { useQuery } from "@tanstack/react-query";
import { ProfileApi } from "../api/Profile.api";
import type { Profil } from "../../interfaces/Profil";

export function useProfil(enabled: boolean = true) {
  return useQuery<Profil>({
    queryKey: ["profil", "me"],
    queryFn: () => ProfileApi.getMyProfile(),
    enabled, // Activer/désactiver la requête selon le paramètre
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
