import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";
import { FeedbackOrganizatorApi } from "../api/Feedback_organizator.api";
import type {
  Feedback,
  FeedbackNotification,
  FeedbackOrganization,
} from "../../interfaces/Feedback";

export function useFeedbackOrganizator(eventId: number) {
  return useQuery({
    queryKey: ["feedback", eventId],
    queryFn: () => FeedbackOrganizatorApi.getFeedbacks(eventId),
    enabled: !!eventId,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

export function useCreateFeedbacks(): UseMutationResult<
  FeedbackOrganization[],
  Error,
  { eventId: number; payload: Feedback[] }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ eventId, payload }) =>
      FeedbackOrganizatorApi.createFeedback(eventId, payload),

    // on suucces invalide les queries concernées, _ est le résultat de la mutation, variables contient l'eventId et le payload
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["feedback", variables.eventId],
      });

      queryClient.invalidateQueries({
        queryKey: ["feedback", "notifications"],
      });
    },
  });
}

export function useNotifications() {
  return useQuery<FeedbackNotification[]>({
    queryKey: ["feedback", "notifications"],
    queryFn: () => FeedbackOrganizatorApi.getNotifications(),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}
