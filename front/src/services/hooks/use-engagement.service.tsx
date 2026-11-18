import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EngagementApi } from "../api/Engagement.api";
import { CLUB_REPUTATION_KEY } from "./use-organization-reputation.service";
import { useAuthStore } from "../../store/auth.store";
import type { OrganizationReviewPayload, ReportReason } from "../../interfaces/Engagement";

const useSessionUserId = () => {
  const userId = useAuthStore((state) => state.user?.id);
  const accessToken = useAuthStore((state) => state.accessToken);
  return userId && accessToken ? userId : null;
};

/** Toutes les données de l'espace sont propres au compte : clé préfixée par son identifiant. */
const key = (userId: number | null, ...rest: unknown[]) => ["engagement", userId, ...rest];

export function useMyKarma() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: key(userId, "karma"),
    queryFn: () => EngagementApi.karma(),
    enabled: userId !== null,
  });
}

export function useMyKarmaHistory() {
  const userId = useSessionUserId();
  return useInfiniteQuery({
    queryKey: key(userId, "karma-history"),
    queryFn: ({ pageParam }) => EngagementApi.karmaHistory({ cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null,
  });
}

export function useMyBadges() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: key(userId, "badges"),
    queryFn: () => EngagementApi.badges(),
    enabled: userId !== null,
  });
}

/** Évaluations par participation (curseur, 50 par page : maximum de l'API). */
export function useMyReviews() {
  const userId = useSessionUserId();
  return useInfiniteQuery({
    queryKey: key(userId, "reviews"),
    queryFn: ({ pageParam }) => EngagementApi.reviews({ cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null,
  });
}

export function useMyReports() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: key(userId, "reports"),
    queryFn: () => EngagementApi.reports(),
    enabled: userId !== null,
  });
}

/** Décisions de modération sur un contenu du compte (chargées à la demande). */
export function useModerationDecisions(reviewId: number | null) {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: key(userId, "moderation", reviewId),
    queryFn: () => EngagementApi.moderation(reviewId!),
    enabled: userId !== null && reviewId !== null,
  });
}

/** Actions sur les évaluations : chaque succès recharge les évaluations et les signalements. */
export function useReviewActions() {
  const queryClient = useQueryClient();
  const userId = useSessionUserId();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key(userId, "reviews") });
    queryClient.invalidateQueries({ queryKey: key(userId, "reports") });
    queryClient.invalidateQueries({ queryKey: key(userId, "moderation") });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    // Avis reçus par une association (réponse, contestation depuis la gestion)
    queryClient.invalidateQueries({ queryKey: [CLUB_REPUTATION_KEY] });
  };
  return {
    submit: useMutation({
      mutationFn: (v: { eventId: number; payload: OrganizationReviewPayload }) =>
        EngagementApi.submitOrganizationReview(v.eventId, v.payload),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: (v: { reviewId: number; payload: OrganizationReviewPayload & { version: number } }) =>
        EngagementApi.updateReview(v.reviewId, v.payload),
      onSuccess: refresh,
    }),
    respond: useMutation({
      mutationFn: (v: { reviewId: number; body: string; version?: number }) =>
        EngagementApi.respond(v.reviewId, { body: v.body, version: v.version }),
      onSuccess: refresh,
    }),
    report: useMutation({
      mutationFn: (v: {
        target: { reviewId: number } | { responseId: number };
        reason: ReportReason;
        explanation?: string;
      }) =>
        "reviewId" in v.target
          ? EngagementApi.reportReview(v.target.reviewId, { reason: v.reason, explanation: v.explanation })
          : EngagementApi.reportResponse(v.target.responseId, { reason: v.reason, explanation: v.explanation }),
      onSuccess: refresh,
    }),
  };
}
