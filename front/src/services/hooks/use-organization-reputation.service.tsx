import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { OrganizationReputationApi } from "../api/OrganizationReputation.api";
import { useAuthStore } from "../../store/auth.store";

/**
 * Clés préfixées par l'association ET le compte : la réponse dépend du lecteur (équipe ou
 * public) et deux associations gérées ne partagent jamais de cache.
 */
export const CLUB_REPUTATION_KEY = "club-reputation";
const useViewer = () => {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const accessToken = useAuthStore((state) => state.accessToken);
  return accessToken ? userId : null;
};
const key = (orgId: number, viewer: number | null, ...rest: unknown[]) => [CLUB_REPUTATION_KEY, orgId, viewer, ...rest];
const valid = (orgId: number) => Number.isInteger(orgId) && orgId > 0;

export function useClubReputation(orgId: number) {
  const viewer = useViewer();
  return useQuery({
    queryKey: key(orgId, viewer, "summary"),
    queryFn: () => OrganizationReputationApi.reputation(orgId),
    enabled: valid(orgId),
  });
}

/** Avis publiés (curseur, 10 par page). */
export function useClubReviews(orgId: number) {
  const viewer = useViewer();
  return useInfiniteQuery({
    queryKey: key(orgId, viewer, "reviews"),
    queryFn: ({ pageParam }) => OrganizationReputationApi.reviews(orgId, { cursor: pageParam, limit: 10 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: valid(orgId),
  });
}

export function useClubKarma(orgId: number) {
  const viewer = useViewer();
  return useQuery({
    queryKey: key(orgId, viewer, "karma"),
    queryFn: () => OrganizationReputationApi.karma(orgId),
    enabled: valid(orgId) && viewer !== null,
  });
}

export function useClubKarmaHistory(orgId: number) {
  const viewer = useViewer();
  return useInfiniteQuery({
    queryKey: key(orgId, viewer, "karma-history"),
    queryFn: ({ pageParam }) => OrganizationReputationApi.karmaHistory(orgId, { cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: valid(orgId) && viewer !== null,
  });
}

export function useClubBadges(orgId: number) {
  const viewer = useViewer();
  return useQuery({
    queryKey: key(orgId, viewer, "badges"),
    queryFn: () => OrganizationReputationApi.badges(orgId),
    enabled: valid(orgId) && viewer !== null,
  });
}

/** Contestations de l'équipe ou décisions sur ses réponses, paginées par le serveur (20). */
export function useClubModeration(orgId: number, kind: "reports" | "decisions") {
  const viewer = useViewer();
  return useInfiniteQuery({
    queryKey: key(orgId, viewer, "moderation", kind),
    queryFn: ({ pageParam }) => OrganizationReputationApi.moderation(orgId, { kind, cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (kind === "reports" ? last.reportsNextCursor : last.decisionsNextCursor) ?? undefined,
    enabled: valid(orgId) && viewer !== null,
  });
}

/** Profil d'un bénévole pour l'équipe d'un événement : chargé à l'ouverture seulement. */
export function useVolunteerProfileInEvent(eventId: number, userId: number | null) {
  const viewer = useViewer();
  return useQuery({
    queryKey: ["volunteer-profile", eventId, userId, viewer],
    queryFn: () => OrganizationReputationApi.volunteerProfile(eventId, userId!),
    enabled: viewer !== null && userId !== null && valid(eventId),
    retry: false,
  });
}

export function useVolunteerReviewsInEvent(eventId: number, userId: number | null) {
  const viewer = useViewer();
  return useInfiniteQuery({
    queryKey: ["volunteer-profile", eventId, userId, viewer, "reviews"],
    queryFn: ({ pageParam }) =>
      OrganizationReputationApi.volunteerReviews(eventId, userId!, { cursor: pageParam, limit: 5 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: viewer !== null && userId !== null && valid(eventId),
    retry: false,
  });
}
