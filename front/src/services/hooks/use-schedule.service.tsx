import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScheduleApi } from "../api/Schedule.api";

/** Clés de cache rafraîchies après un report, une annulation ou une réponse. */
const KEY_ROOTS = ["event", "events", "homePage", "page", "task", "reconfirmations", "eventHistory"];

function useRefresh() {
    const queryClient = useQueryClient();
    return () =>
        queryClient.invalidateQueries({
            predicate: (query) => KEY_ROOTS.includes(String(query.queryKey[0])),
        });
}

export function useEventReconfirmations(eventId: number, enabled = true) {
    return useQuery({
        queryKey: ["reconfirmations", "event", eventId],
        queryFn: () => ScheduleApi.eventReconfirmations(eventId),
        enabled: enabled && eventId > 0,
        retry: false,
    });
}

export function useEventHistory(eventId: number, enabled = true) {
    return useQuery({
        queryKey: ["eventHistory", eventId],
        queryFn: () => ScheduleApi.eventHistory(eventId),
        enabled: enabled && eventId > 0,
        retry: false,
    });
}

export function useMyReconfirmations() {
    return useQuery({
        queryKey: ["reconfirmations", "mine"],
        queryFn: () => ScheduleApi.mine(),
        retry: false,
    });
}

/**
 * Mutations organisateur : un aperçu (`dryRun`) n'écrit rien et ne rafraîchit pas le cache ;
 * une application (réussie ou refusée par l'API) rafraîchit tout ce qui dépend des créneaux.
 */
export function useScheduleMutations() {
    const refresh = useRefresh();
    const settle = (_d: unknown, _e: unknown, v: [number, { dryRun?: boolean }]) => {
        if (!v[1].dryRun) void refresh();
    };
    return {
        rescheduleEvent: useMutation({
            mutationFn: (v: Parameters<typeof ScheduleApi.rescheduleEvent>) => ScheduleApi.rescheduleEvent(...v),
            onSettled: settle,
        }),
        rescheduleSlot: useMutation({
            mutationFn: (v: Parameters<typeof ScheduleApi.rescheduleSlot>) => ScheduleApi.rescheduleSlot(...v),
            onSettled: settle,
        }),
        cancelSlot: useMutation({
            mutationFn: (v: Parameters<typeof ScheduleApi.cancelSlot>) => ScheduleApi.cancelSlot(...v),
            onSettled: settle,
        }),
    };
}

export function useReconfirmationAnswers() {
    const refresh = useRefresh();
    return {
        accept: useMutation({ mutationFn: (id: number) => ScheduleApi.accept(id), onSettled: refresh }),
        refuse: useMutation({
            mutationFn: (v: { id: number; note?: string }) => ScheduleApi.refuse(v.id, v.note),
            onSettled: refresh,
        }),
    };
}
