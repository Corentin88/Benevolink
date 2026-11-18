import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { MissionCategoryApi, type MissionCategory } from "../api/MissionCategory.api";

/** Catalogue des catégories de mission (archivées comprises, pour l'affichage). */
export function useMissionCategories(): UseQueryResult<MissionCategory[], Error> {
  return useQuery({
    queryKey: ["mission-categories"],
    queryFn: () => MissionCategoryApi.getAll(),
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  });
}
