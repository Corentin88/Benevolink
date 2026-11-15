import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from "@tanstack/react-query";

import type { Domain } from "../../interfaces/Domain";
import { DomainApi } from "../api/Domain.api";

export function useGetDomain(): UseQueryResult<Domain[], Error> {
  return useQuery({
    queryKey: ["domain"],
    queryFn: () => DomainApi.getAll(),
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

export function useCreateDomain() :UseMutationResult<Domain, Error, string>{
    const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => DomainApi.create(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["domain"] });
    },
  });
}

export function useUpdateDomain() :UseMutationResult<Domain, Error, {oldName: string, newName: string}>{
    const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({oldName, newName}: {oldName: string, newName: string}) => DomainApi.update(oldName, newName),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["domain"] });
    },
  });
}

export function useDeleteDomain() :UseMutationResult<void, Error, string>{
    const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => DomainApi.delete(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["domain"] });
    },
  });
}
