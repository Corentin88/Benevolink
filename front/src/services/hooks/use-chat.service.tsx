import { useEffect, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChatApi } from "../api/Chat.api";
import { useAuthStore } from "../../store/auth.store";
import type { AttachmentKindFilter, ChatPreferences, RoomFilter } from "../../interfaces/Chat";

/** Compteur de la messagerie : une requête légère par minute, onglet visible, compte connecté. */
export const CHAT_POLL_MS = 60_000;

export const useChatSessionUserId = () => {
  const userId = useAuthStore((state) => state.user?.id);
  const accessToken = useAuthStore((state) => state.accessToken);
  return userId && accessToken ? userId : null;
};

/** Valeur stabilisée après un délai (recherche). */
export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

// ── Salons ──

export function useChatUnread() {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "unread", userId],
    queryFn: () => ChatApi.unreadCount(),
    enabled: userId !== null,
    refetchInterval: CHAT_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export function useChatRooms(filter: RoomFilter, q: string) {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat", "rooms", userId, filter, q],
    queryFn: ({ pageParam }) => ChatApi.rooms({ filter, q: q || undefined, cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null,
    retry: false,
  });
}

export function useChatRoom(roomId: number | null) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "room", userId, roomId],
    queryFn: () => ChatApi.room(roomId as number),
    enabled: userId !== null && roomId !== null,
    retry: false,
  });
}

/** Salon d'un événement : réponse 200 = accès ; toute erreur = aucun bouton (jamais d'affichage inutile). */
export function useRoomOfEvent(eventId: number | null, enabled = true) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "event-room", userId, eventId],
    queryFn: () => ChatApi.roomOfEvent(eventId as number),
    enabled: enabled && userId !== null && eventId !== null && eventId > 0,
    retry: false,
    staleTime: 60_000,
  });
}

export function useParticipants(roomId: number, taskId: number | undefined, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "participants", userId, roomId, taskId ?? null],
    queryFn: () => ChatApi.participants(roomId, taskId),
    enabled: enabled && userId !== null,
    retry: false,
    staleTime: 15_000,
  });
}

export function usePins(roomId: number, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "pins", userId, roomId],
    queryFn: () => ChatApi.pins(roomId),
    enabled: enabled && userId !== null,
    retry: false,
  });
}

export function useAnnouncements(roomId: number, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat", "announcements", userId, roomId],
    queryFn: ({ pageParam }) => ChatApi.announcements(roomId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && userId !== null,
    retry: false,
  });
}

export function useAcks(messageId: number | null) {
  return useQuery({
    queryKey: ["chat", "acks", messageId],
    queryFn: () => ChatApi.acks(messageId as number),
    enabled: messageId !== null,
    retry: false,
  });
}

export function useChatSearch(roomId: number, q: string) {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat", "search", userId, roomId, q],
    queryFn: ({ pageParam }) => ChatApi.search(roomId, q, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null && q.trim().length >= 2,
    retry: false,
  });
}

export function useMuteRoom(roomId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (muted: boolean) => ChatApi.mute(roomId, muted),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["chat", "room"] });
      queryClient.invalidateQueries({ queryKey: ["chat", "rooms"] });
    },
  });
}

// ── Préférences et badges mis en avant ──

export function useChatPreferences() {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat-preferences", userId],
    queryFn: () => ChatApi.preferences(),
    enabled: userId !== null,
    retry: false,
  });
}

export function useUpdateChatPreferences() {
  const userId = useChatSessionUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<ChatPreferences>) => ChatApi.updatePreferences(patch),
    onSuccess: (prefs) => queryClient.setQueryData(["chat-preferences", userId], prefs),
  });
}

export function useFeaturedBadges() {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat-featured-badges", userId],
    queryFn: () => ChatApi.featuredBadges(),
    enabled: userId !== null,
    retry: false,
  });
}

export function useSetFeaturedBadges() {
  const userId = useChatSessionUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (codes: string[] | null) => ChatApi.setFeaturedBadges(codes),
    onSuccess: (data) => queryClient.setQueryData(["chat-featured-badges", userId], data),
  });
}

// ── Responsabilités événementielles (7a) ──

export function useCoOrganizers(eventId: number, enabled = true) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["event-responsibility", userId, eventId, "co-organizers"],
    queryFn: () => ChatApi.coOrganizers(eventId),
    enabled: enabled && userId !== null && eventId > 0,
    retry: false,
  });
}

export function useEventTransfers(eventId: number, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["event-responsibility", userId, eventId, "transfers"],
    queryFn: () => ChatApi.transfers(eventId),
    enabled: enabled && userId !== null && eventId > 0,
    retry: false,
  });
}

export function useMyTransfers() {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["principal-transfers", userId],
    queryFn: () => ChatApi.myTransfers(),
    enabled: userId !== null,
    retry: false,
  });
}

/** Mutations de responsabilité : l'événement, le compte (délégation) et les salons peuvent changer. */
export function useResponsibilityActions(eventId: number) {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["event-responsibility"] });
    queryClient.invalidateQueries({ queryKey: ["principal-transfers"] });
    queryClient.invalidateQueries({ queryKey: ["chat"] });
    queryClient.invalidateQueries({ queryKey: ["account"] });
    queryClient.invalidateQueries({ queryKey: ["events"] });
    queryClient.invalidateQueries({ queryKey: ["event"] });
  };
  return {
    designate: useMutation({ mutationFn: (userId: number) => ChatApi.designate(eventId, userId), onSuccess: refresh }),
    remove: useMutation({
      mutationFn: ({ userId, reason }: { userId: number; reason?: string }) =>
        ChatApi.removeCoOrganizer(eventId, userId, reason),
      onSuccess: refresh,
    }),
    propose: useMutation({ mutationFn: (userId: number) => ChatApi.proposeTransfer(eventId, userId), onSuccess: refresh }),
    cancel: useMutation({ mutationFn: (id: number) => ChatApi.cancelTransfer(id), onSuccess: refresh }),
  };
}

export function useTransferAnswer() {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["principal-transfers"] });
    queryClient.invalidateQueries({ queryKey: ["event-responsibility"] });
    queryClient.invalidateQueries({ queryKey: ["chat"] });
    queryClient.invalidateQueries({ queryKey: ["account"] });
    queryClient.invalidateQueries({ queryKey: ["events"] });
    queryClient.invalidateQueries({ queryKey: ["event"] });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };
  return {
    accept: useMutation({ mutationFn: (id: number) => ChatApi.acceptTransfer(id), onSuccess: refresh }),
    decline: useMutation({ mutationFn: (id: number) => ChatApi.declineTransfer(id), onSuccess: refresh }),
  };
}

// ── Pièces jointes (7g) ──

export function useAttachmentQuota(roomId: number, enabled = true) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "attachment-quota", userId, roomId],
    queryFn: () => ChatApi.attachmentQuota(roomId),
    enabled: enabled && userId !== null,
    retry: false,
    staleTime: 30_000,
  });
}

export function useRoomAttachments(roomId: number, filters: { q: string; kind: AttachmentKindFilter; mine: boolean }) {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat", "attachments", userId, roomId, filters.q, filters.kind, filters.mine],
    queryFn: ({ pageParam }) =>
      ChatApi.attachments(roomId, { q: filters.q || undefined, kind: filters.kind, mine: filters.mine, cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null,
    retry: false,
  });
}

/** Quotas et formats du salon pour le compte connecté. */
export function useUploadRules(roomId: number) {
  const query = useAttachmentQuota(roomId);
  return { quota: query.data, loading: query.isLoading, failed: !!query.error };
}

// ── Modération et signalements (7h-7i) ──

export function useModerationLog(roomId: number, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat", "moderation-log", userId, roomId],
    queryFn: ({ pageParam }) => ChatApi.moderationLog(roomId, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && userId !== null,
    retry: false,
  });
}

export function useRoomReports(roomId: number, status: "open" | "closed", enabled: boolean) {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat", "room-reports", userId, roomId, status],
    queryFn: ({ pageParam }) => ChatApi.roomReports(roomId, status, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && userId !== null,
    retry: false,
  });
}

/** Compteur de signalements ouverts (bouton « Signalements » de l'équipe). */
export function useOpenReportCount(roomId: number, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["chat", "room-reports-count", userId, roomId],
    queryFn: async () => (await ChatApi.roomReports(roomId, "open")).openCount,
    enabled: enabled && userId !== null,
    retry: false,
    staleTime: 30_000,
  });
}

export function useExclusions(eventId: number, enabled: boolean) {
  const userId = useChatSessionUserId();
  return useQuery({
    queryKey: ["event-responsibility", userId, eventId, "exclusions"],
    queryFn: () => ChatApi.exclusions(eventId),
    enabled: enabled && userId !== null && eventId > 0,
    retry: false,
  });
}

export function useMyDecisions() {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat-moderation", userId, "decisions"],
    queryFn: ({ pageParam }) => ChatApi.myDecisions(pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null,
    retry: false,
  });
}

export function useMyChatReports() {
  const userId = useChatSessionUserId();
  return useInfiniteQuery({
    queryKey: ["chat-moderation", userId, "reports"],
    queryFn: ({ pageParam }) => ChatApi.myReports(pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: userId !== null,
    retry: false,
  });
}

/** Toute écriture de modération : listes de salon, suivi personnel et responsabilités à relire. */
export function useInvalidateModeration() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["chat"] });
    void queryClient.invalidateQueries({ queryKey: ["chat-moderation"] });
    void queryClient.invalidateQueries({ queryKey: ["event-responsibility"] });
  };
}
