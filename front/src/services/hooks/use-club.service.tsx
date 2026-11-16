import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { ClubApi } from "../api/Club.api";
import type { CreateClubForm } from "../../interfaces/CreateClubForm";
import type {
  AdminClubSummary,
  Club,
  ClubInvitation,
  ClubLifecycleState,
  ClubManager,
  MembershipAccepted,
  MyClub,
  MyInvitation,
  MyTransfer,
  OwnershipTransfer,
} from "../../interfaces/Club";

/*
 * Clés de cache : tout est rangé sous ["club"] pour qu'une invalidation globale
 * (création, archivage, acceptation…) rafraîchisse fiche, listes et équipe.
 *   ["club", id]                  fiche (GET /club/:id, avec myRole)
 *   ["club", "mine"]              mes associations
 *   ["club", "admin"]             liste d'administration
 *   ["club", id, "managers"]      équipe
 *   ["club", id, "invitations"]   invitations envoyées
 *   ["club", "invitations", "me"] / ["club", "transfers", "me"]  reçues
 * Les événements dépendent du statut de l'association : leurs requêtes sont aussi
 * invalidées après un changement de cycle de vie.
 */
function useInvalidateClubs(withEvents = false) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["club"] });
    // Appartenance modifiée (création, invitation, transfert) : l'espace organisateur s'ouvre
    // ou se ferme sans reconnexion (GET /account → isOrganizer)
    queryClient.invalidateQueries({ queryKey: ["account"] });
    if (withEvents) {
      queryClient.invalidateQueries({
        predicate: (query) => EVENT_KEY_ROOTS.includes(String(query.queryKey[0])),
      });
    }
  };
}

/** Racines des clés de cache des listes et fiches d'événements (use-event.service). */
const EVENT_KEY_ROOTS = ["event", "events", "homePage", "page"];

// ───────────────────────────── Lecture ─────────────────────────────

export function useClubId(id: number): UseQueryResult<Club, Error> {
  return useQuery({
    queryKey: ["club", id],
    queryFn: () => ClubApi.getById(id),
    enabled: !!id,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

/** Associations dont l'utilisateur connecté est propriétaire ou gestionnaire. */
export function useMyClubs(enabled = true): UseQueryResult<MyClub[], Error> {
  return useQuery({
    queryKey: ["club", "mine"],
    queryFn: () => ClubApi.getMine(),
    enabled,
    retry: false,
    staleTime: 60 * 1000,
  });
}

/** Liste d'administration de toutes les associations (admin uniquement). */
export function useAdminClubs(): UseQueryResult<AdminClubSummary[], Error> {
  return useQuery({
    queryKey: ["club", "admin"],
    queryFn: () => ClubApi.getAllForAdmin(),
    retry: false,
    staleTime: 60 * 1000,
  });
}

export function useClubManagers(id: number, enabled = true): UseQueryResult<ClubManager[], Error> {
  return useQuery({
    queryKey: ["club", id, "managers"],
    queryFn: () => ClubApi.getManagers(id),
    enabled: !!id && enabled,
    retry: false,
  });
}

export function useClubInvitations(id: number, enabled = true): UseQueryResult<ClubInvitation[], Error> {
  return useQuery({
    queryKey: ["club", id, "invitations"],
    queryFn: () => ClubApi.getInvitations(id),
    enabled: !!id && enabled,
    retry: false,
  });
}

export function useMyInvitations(): UseQueryResult<MyInvitation[], Error> {
  return useQuery({
    queryKey: ["club", "invitations", "me"],
    queryFn: () => ClubApi.getMyInvitations(),
    retry: false,
  });
}

export function useMyTransfers(): UseQueryResult<MyTransfer[], Error> {
  return useQuery({
    queryKey: ["club", "transfers", "me"],
    queryFn: () => ClubApi.getMyTransfers(),
    retry: false,
  });
}

// ───────────────────────────── Création / modification ─────────────────────────────

export function useCreateClub(): UseMutationResult<Club, Error, CreateClubForm> {
  const invalidate = useInvalidateClubs();
  return useMutation({
    mutationFn: (payload: CreateClubForm) => ClubApi.create(payload),
    onSuccess: invalidate,
  });
}

export function useUpdateClub(): UseMutationResult<Club, Error, { id: number; payload: CreateClubForm }> {
  const invalidate = useInvalidateClubs();
  return useMutation({
    mutationFn: ({ id, payload }) => ClubApi.updateClub(id, payload),
    onSuccess: invalidate,
  });
}

// ───────────────────────────── Cycle de vie (propriétaire) ─────────────────────────────

export function useArchiveClub(): UseMutationResult<ClubLifecycleState, Error, number> {
  const invalidate = useInvalidateClubs(true);
  return useMutation({ mutationFn: (id: number) => ClubApi.archive(id), onSuccess: invalidate });
}

export function useReactivateClub(): UseMutationResult<ClubLifecycleState, Error, number> {
  const invalidate = useInvalidateClubs(true);
  return useMutation({ mutationFn: (id: number) => ClubApi.reactivate(id), onSuccess: invalidate });
}

// ───────────────────────────── Équipe et invitations ─────────────────────────────

export function useRemoveManager(): UseMutationResult<void, Error, { clubId: number; userId: number }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clubId, userId }) => ClubApi.removeManager(clubId, userId),
    onSuccess: (_data, { clubId }) => {
      queryClient.invalidateQueries({ queryKey: ["club", clubId, "managers"] });
      queryClient.invalidateQueries({ queryKey: ["club", "mine"] });
      // Fiche marquée périmée sans rechargement immédiat : après « Quitter », une
      // association non active renverrait 404 (et donc une redirection vers /404)
      queryClient.invalidateQueries({ queryKey: ["club", clubId], exact: true, refetchType: "none" });
    },
  });
}

export function useInviteManager(): UseMutationResult<ClubInvitation, Error, { clubId: number; mail: string }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clubId, mail }) => ClubApi.invite(clubId, mail),
    onSuccess: (_data, { clubId }) =>
      queryClient.invalidateQueries({ queryKey: ["club", clubId, "invitations"] }),
  });
}

export function useRevokeInvitation(): UseMutationResult<void, Error, { clubId: number; invitationId: number }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clubId, invitationId }) => ClubApi.revokeInvitation(clubId, invitationId),
    // Aussi en cas d'erreur (invitation déjà traitée : la liste a changé)
    onSettled: (_data, _error, { clubId }) =>
      queryClient.invalidateQueries({ queryKey: ["club", clubId, "invitations"] }),
  });
}

export function useAcceptInvitation(): UseMutationResult<MembershipAccepted, Error, number> {
  const invalidate = useInvalidateClubs();
  return useMutation({ mutationFn: (id: number) => ClubApi.acceptInvitation(id), onSettled: invalidate });
}

export function useDeclineInvitation(): UseMutationResult<void, Error, number> {
  const invalidate = useInvalidateClubs();
  return useMutation({ mutationFn: (id: number) => ClubApi.declineInvitation(id), onSettled: invalidate });
}

// ───────────────────────────── Transfert de propriété ─────────────────────────────

// onSettled : GET /club/:id expose `pendingTransfer`, il doit être rechargé
export function useRequestTransfer(): UseMutationResult<OwnershipTransfer, Error, { clubId: number; toUserId: number }> {
  const invalidate = useInvalidateClubs();
  return useMutation({
    mutationFn: ({ clubId, toUserId }) => ClubApi.requestTransfer(clubId, toUserId),
    onSettled: invalidate,
  });
}

export function useCancelTransfer(): UseMutationResult<void, Error, number> {
  const invalidate = useInvalidateClubs();
  return useMutation({ mutationFn: (clubId: number) => ClubApi.cancelTransfer(clubId), onSettled: invalidate });
}

export function useAcceptTransfer(): UseMutationResult<MembershipAccepted, Error, number> {
  const invalidate = useInvalidateClubs();
  return useMutation({ mutationFn: (id: number) => ClubApi.acceptTransfer(id), onSettled: invalidate });
}

export function useDeclineTransfer(): UseMutationResult<void, Error, number> {
  const invalidate = useInvalidateClubs();
  return useMutation({ mutationFn: (id: number) => ClubApi.declineTransfer(id), onSettled: invalidate });
}

// ───────────────────────────── Administration ─────────────────────────────

export function useSetClubVerification(): UseMutationResult<
  ClubLifecycleState,
  Error,
  { id: number; verified: boolean }
> {
  const invalidate = useInvalidateClubs();
  return useMutation({ mutationFn: ({ id, verified }) => ClubApi.setVerification(id, verified), onSuccess: invalidate });
}

export function useSuspendClub(): UseMutationResult<ClubLifecycleState, Error, { id: number; reason: string }> {
  const invalidate = useInvalidateClubs(true);
  return useMutation({ mutationFn: ({ id, reason }) => ClubApi.suspend(id, reason), onSuccess: invalidate });
}

export function useUnsuspendClub(): UseMutationResult<ClubLifecycleState, Error, number> {
  const invalidate = useInvalidateClubs(true);
  return useMutation({ mutationFn: (id: number) => ClubApi.unsuspend(id), onSettled: invalidate });
}
