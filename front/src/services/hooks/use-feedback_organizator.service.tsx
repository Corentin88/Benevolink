import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { FeedbackOrganizatorApi } from "../api/Feedback_organizator.api";
import type {
  FeedbackNotification,
  VolunteerReviewPayload,
} from "../../interfaces/Feedback";

export function useFeedbackOrganizator(eventId: number) {
  return useQuery({
    queryKey: ["feedback", eventId],
    queryFn: () => FeedbackOrganizatorApi.getFeedbacks(eventId),
    enabled: !!eventId,
    retry: false,
  });
}

/** Dépôt (POST) ou modification avant révélation (PATCH, version attendue). */
export function useSaveVolunteerReview(eventId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      userId: number;
      payload: VolunteerReviewPayload;
      existing?: { id: number; version: number };
    }) =>
      input.existing
        ? FeedbackOrganizatorApi.updateReview(input.existing.id, {
            ...input.payload,
            version: input.existing.version,
          })
        : FeedbackOrganizatorApi.createReview(eventId, input.userId, input.payload),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["feedback", eventId] });
      queryClient.invalidateQueries({ queryKey: ["feedback", "notifications"] });
    },
  });
}

export function useNotifications() {
  return useQuery<FeedbackNotification[]>({
    queryKey: ["feedback", "notifications"],
    queryFn: () => FeedbackOrganizatorApi.getNotifications(),
    retry: false,
    staleTime: 60 * 1000,
  });
}
