import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TaskApi } from "../api/Task.api";
import { useAuthStore } from "../../store/auth.store";

export function useTaskOneEventVolunteer(eventId: number) {
    const userId = useAuthStore((state) => state.user)
    return useQuery({
        queryKey: ["task", eventId, userId],
        queryFn: () => TaskApi.getTaskOneEventVolunteer(eventId),
        enabled: eventId > 0,
        refetchOnWindowFocus: false,
        retry: false,
        staleTime: 5 * 60 * 1000,
    })
}

export function useSkillCategories() {
    return useQuery({
        queryKey: ["skillCategories"],
        queryFn: () => TaskApi.getCategories(),
        refetchOnWindowFocus: false,
        retry: false,
        staleTime: 30 * 60 * 1000,
    })
}

/** Racines des clés de cache impactées par une écriture de tâche ou de créneau. */
const KEY_ROOTS = ["event", "events", "homePage", "page", "task"];

/**
 * Mutations de gestion des tâches et créneaux. Les erreurs (409 métier, version périmée…)
 * sont remontées à l'appelant ; toute réussite ou version périmée rafraîchit la fiche.
 */
export function useTaskMutations() {
    const queryClient = useQueryClient();
    const refresh = () =>
        queryClient.invalidateQueries({
            predicate: (query) => KEY_ROOTS.includes(String(query.queryKey[0])),
        });
    const options = { onSettled: refresh };
    return {
        createTask: useMutation({ mutationFn: (v: Parameters<typeof TaskApi.createTask>) => TaskApi.createTask(...v), ...options }),
        updateTask: useMutation({ mutationFn: (v: Parameters<typeof TaskApi.updateTask>) => TaskApi.updateTask(...v), ...options }),
        deleteTask: useMutation({ mutationFn: (v: Parameters<typeof TaskApi.deleteTask>) => TaskApi.deleteTask(...v), ...options }),
        addSlot: useMutation({ mutationFn: (v: Parameters<typeof TaskApi.addSlot>) => TaskApi.addSlot(...v), ...options }),
        updateSlot: useMutation({ mutationFn: (v: Parameters<typeof TaskApi.updateSlot>) => TaskApi.updateSlot(...v), ...options }),
        deleteSlot: useMutation({ mutationFn: (v: Parameters<typeof TaskApi.deleteSlot>) => TaskApi.deleteSlot(...v), ...options }),
    };
}
