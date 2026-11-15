import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { UserApi } from "../api/User.api";
import type { UserDetails, UserSummary } from "../../interfaces/User";

export function useGetUsers(): UseQueryResult<UserSummary[], Error> {
    return useQuery({
        queryKey: ["users"],
        queryFn: () => UserApi.getAll(),
        refetchOnWindowFocus: false,
        retry: false,
        staleTime: 5 * 60 * 1000,
    });
}

export function useGetUserDetails(userId: number | null): UseQueryResult<UserDetails, Error> {
    return useQuery({
        queryKey: ["user", userId],
        queryFn: () => UserApi.getDetails(userId!),
        enabled: !!userId,
        refetchOnWindowFocus: false,
        retry: false,
        staleTime: 5 * 60 * 1000,
    });
}

export function useUpdateUserRole() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn:({id, role}: {id: number, role: "volunteer" | "organisator" | "admin"}) => UserApi.updateRole(id, role),
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({ queryKey: ["users"] });
            queryClient.invalidateQueries({ queryKey: ["user", variables.id] });
        },
    });
}

export function useDeleteUser() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => UserApi.delete(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["users"] });
        },
    });
}
