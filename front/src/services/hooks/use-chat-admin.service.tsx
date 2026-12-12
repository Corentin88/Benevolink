import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChatAdminApi, type AdminReportFilter } from "../api/ChatAdmin.api";
import type { AdminDecisionInput } from "../../interfaces/Chat";

const KEY = "admin-chat-reports";

export function useChatReportSummary() {
  return useQuery({ queryKey: [KEY, "summary"], queryFn: () => ChatAdminApi.summary(), retry: false, staleTime: 30_000 });
}

export function useAdminChatReports(params: { status: AdminReportFilter; page: number; pageSize: number }) {
  return useQuery({
    queryKey: [KEY, "list", params],
    queryFn: () => ChatAdminApi.reports(params),
    retry: false,
    placeholderData: (previous) => previous,
  });
}

export function useAdminChatReport(id: number | null) {
  return useQuery({
    queryKey: [KEY, "one", id],
    queryFn: () => ChatAdminApi.report(id as number),
    enabled: id !== null,
    retry: false,
    // Consultation journalisée : pas de relecture automatique
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
}

export function useAdminChatDecision() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; body: AdminDecisionInput }) => ChatAdminApi.decide(v.id, v.body),
    onSuccess: (report) => {
      queryClient.setQueryData([KEY, "one", report.id], report);
      void queryClient.invalidateQueries({ queryKey: [KEY, "list"] });
      void queryClient.invalidateQueries({ queryKey: [KEY, "summary"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-suspension"] });
    },
  });
}

export function useAccountSuspension(userId: number | null) {
  return useQuery({
    queryKey: ["admin-suspension", userId],
    queryFn: () => ChatAdminApi.suspension(userId as number),
    enabled: userId !== null,
    retry: false,
  });
}

export function useLiftSuspension() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: number; reason: string }) => ChatAdminApi.liftSuspension(v.userId, v.reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-suspension"] });
      void queryClient.invalidateQueries({ queryKey: [KEY] });
    },
  });
}
