import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminReputationApi, type ReportStatus } from "../api/AdminReputation.api";

const KEY = "admin-reputation";

/** Compteur global des dossiers de modération en attente (rafraîchi chaque minute). */
export function useOpenReportCount() {
  return useQuery({
    queryKey: [KEY, "report-summary"],
    queryFn: () => AdminReputationApi.reportSummary(),
    refetchInterval: 60_000,
  });
}

/** Signalements paginés côté serveur (curseur). */
export function useAdminReports(filters: { status: ReportStatus | "all"; target?: "review" | "response" }) {
  return useInfiniteQuery({
    queryKey: [KEY, "reports", filters],
    queryFn: ({ pageParam }) => AdminReputationApi.reports({ ...filters, cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useAdminReviewFile(reviewId: number | null) {
  return useQuery({
    queryKey: [KEY, "review", reviewId],
    queryFn: () => AdminReputationApi.reviewFile(reviewId!),
    enabled: reviewId !== null,
    retry: false,
  });
}

export function useReputationSettings() {
  return useQuery({ queryKey: [KEY, "settings"], queryFn: () => AdminReputationApi.settings(), staleTime: 5 * 60_000 });
}

export function useAdminBadges(params: { q?: string; beneficiary?: string; family?: string; status?: string; page: number }) {
  return useQuery({
    queryKey: [KEY, "badges", params],
    queryFn: () => AdminReputationApi.badges({ ...params, limit: 20 }),
    placeholderData: keepPreviousData,
  });
}

export function useAdminBadge(id: number | null) {
  return useQuery({
    queryKey: [KEY, "badge", id],
    queryFn: () => AdminReputationApi.badge(id!),
    enabled: id !== null,
  });
}

export function useAdminCategories() {
  return useQuery({ queryKey: [KEY, "categories"], queryFn: () => AdminReputationApi.categories() });
}

export function useAdminPresets() {
  return useQuery({ queryKey: [KEY, "presets"], queryFn: () => AdminReputationApi.presets() });
}

/**
 * Mutation d'administration : chaque succès recharge toutes les vues d'administration de la
 * réputation, ainsi que les catalogues lus par les autres écrans (catégories, modèles).
 */
export function useAdminMutation<V, R>(fn: (v: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [KEY] });
      queryClient.invalidateQueries({ queryKey: ["mission-categories"] });
    },
  });
}
