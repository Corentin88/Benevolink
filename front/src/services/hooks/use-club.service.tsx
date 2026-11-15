import {
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { ClubApi } from "../api/Club.api";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { CreateClubForm } from "../../interfaces/CreateClubForm";
import type { AdminClubSummary, Club } from "../../interfaces/Club";

export function useCreateClub(): UseMutationResult<
  Club,
  Error,
  CreateClubForm
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateClubForm) => ClubApi.create(payload), // Créer le club
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["club"] }); // Invalider la requête
    },
    onError: (error) => {
      console.error(error);
    },
  });
}

export function useUpdateClub(): UseMutationResult<
  Club,
  Error,
  { id: number; payload: CreateClubForm }
> {
  const queryClient = useQueryClient(); // Client pour invalider les requêtes

  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: CreateClubForm }) =>
      ClubApi.updateClub(id, payload), // Mettre à jour le club
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["club"] }); // Invalider la requête
    },
    onError: (error) => {
      console.error(error);
    },
  });
}

export function useClubId(id: number): UseQueryResult<Club, Error> {
  return useQuery({
    queryKey: ["club", id],
    queryFn: () => ClubApi.getById(id),
    enabled: !!id, // Activer la requête seulement si l'ID est présent
    refetchOnWindowFocus: false, // Ne pas rafraîchir la requête quand la fenêtre reprend le focus
    retry: false, // Ne pas réessayer en cas d'erreur
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useClubByOrganisatorId(
  organisatorId: number,
): UseQueryResult<Club[], Error> {
  return useQuery({
    queryKey: ["club", "list", organisatorId],
    queryFn: () => ClubApi.getClubByOrganisator(organisatorId),
    enabled: !!organisatorId, // Activer la requête seulement si l'ID est présent
    retry: false, // Ne pas réessayer en cas d'erreur
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useDeleteClub(): UseMutationResult<void, Error, number> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => ClubApi.deleteClub(id), // Supprimer le club
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["club"] }); // Invalider la requête
    },
    onError: (error) => {
      console.error(error);
    },
  });
}

// Liste d'administration de toutes les associations (admin uniquement)
export function useAdminClubs(): UseQueryResult<AdminClubSummary[], Error> {
  return useQuery({
    queryKey: ["club", "admin"],
    queryFn: () => ClubApi.getAllForAdmin(),
    retry: false,
    staleTime: 60 * 1000,
  });
}
