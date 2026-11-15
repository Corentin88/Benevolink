import { useQuery } from "@tanstack/react-query";
import { TaskApi } from "../api/Task.api";
import { useAuthStore } from "../../store/auth.store";

export function useTaskOneEventVolunteer(eventId: number) {
    const userId = useAuthStore((state) => state.user)
    return useQuery({
        queryKey: ["task", eventId, userId],
        queryFn: () => TaskApi.getTaskOneEventVolunteer(eventId),
        refetchOnWindowFocus: false,
        retry: false,
        staleTime: 5 * 60 * 1000,
    })

}
