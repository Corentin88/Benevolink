import { useMemo } from "react";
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

/** Libellé affiché d'une catégorie (identifiant stable → libellé corrigé, sinon l'identifiant). */
export function useCategoryLabel(): (name: string) => string {
  const { data } = useMissionCategories();
  return useMemo(() => {
    const labels = new Map((data ?? []).map((c) => [c.name, c.displayName ?? c.name]));
    return (name: string) => labels.get(name) ?? name;
  }, [data]);
}
