import { useQuery } from "@tanstack/react-query";
import { TaskPreset, type ITaskPreset } from "../api/TaskPreset.api";

export function useTablePreset() {
    return useQuery<ITaskPreset[]> ({
        queryKey: ["taskPreset"],
        queryFn: () => TaskPreset.getTaskPreset(),
        refetchOnWindowFocus: false,
        retry: false,
        staleTime: 5 * 60 * 1000,
    })
}
