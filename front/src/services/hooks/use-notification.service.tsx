import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NotificationApi } from "../api/Notification.api";
import { useAuthStore } from "../../store/auth.store";
import type { NotificationPreferences } from "../../interfaces/Notification";

/** Actualisation de la cloche : une requête légère par minute, onglet visible et compte connecté. */
export const NOTIFICATION_POLL_MS = 60_000;

const useSessionUserId = () => {
    const userId = useAuthStore((state) => state.user?.id);
    const accessToken = useAuthStore((state) => state.accessToken);
    return userId && accessToken ? userId : null;
};

export function useUnreadNotifications() {
    const userId = useSessionUserId();
    return useQuery({
        queryKey: ["notifications", "unread", userId],
        queryFn: () => NotificationApi.unreadCount(),
        enabled: userId !== null,
        refetchInterval: NOTIFICATION_POLL_MS,
        // Onglet masqué : pas d'interrogation (comportement par défaut, explicité)
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        retry: false,
    });
}

/** Notifications récentes du panneau de la cloche (chargées à l'ouverture). */
export function useRecentNotifications(enabled: boolean) {
    const userId = useSessionUserId();
    return useQuery({
        queryKey: ["notifications", "recent", userId],
        queryFn: () => NotificationApi.list({ limit: 8 }),
        enabled: enabled && userId !== null,
        staleTime: 0,
        retry: false,
    });
}

/** Historique paginé (curseur) de la page « Mes notifications ». */
export function useNotificationHistory(unreadOnly: boolean) {
    const userId = useSessionUserId();
    return useInfiniteQuery({
        queryKey: ["notifications", "history", userId, unreadOnly],
        queryFn: ({ pageParam }) => NotificationApi.list({ cursor: pageParam, limit: 20, unread: unreadOnly || undefined }),
        initialPageParam: undefined as number | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        enabled: userId !== null,
        refetchInterval: NOTIFICATION_POLL_MS,
        retry: false,
    });
}

export function useNotificationActions() {
    const queryClient = useQueryClient();
    const onSettled = () => queryClient.invalidateQueries({ queryKey: ["notifications"] });
    return {
        markRead: useMutation({ mutationFn: (id: number) => NotificationApi.markRead(id), onSettled }),
        markAllRead: useMutation({ mutationFn: () => NotificationApi.markAllRead(), onSettled }),
    };
}

/** Préférences facultatives du compte connecté (lot 5c). */
export function useNotificationPreferences() {
    const userId = useSessionUserId();
    return useQuery({
        queryKey: ["notification-preferences", userId],
        queryFn: () => NotificationApi.preferences(),
        enabled: userId !== null,
        retry: false,
    });
}

/** Enregistre un interrupteur ; le cache reprend la réponse de l'API (état réellement enregistré). */
export function useUpdateNotificationPreferences() {
    const userId = useSessionUserId();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (patch: Partial<NotificationPreferences>) => NotificationApi.updatePreferences(patch),
        onSuccess: (prefs) => queryClient.setQueryData(["notification-preferences", userId], prefs),
    });
}
