import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DiscoveryApi } from "../api/Discovery.api";
import { useAuthStore } from "../../store/auth.store";
import type { FavoriteIds } from "../../interfaces/Discovery";

const IDS_PREFIX = ["favorites", "ids"] as const;

/** Identifiants des favoris et suivis du compte (états des cœurs). Inactif pour un visiteur. */
export function useFavoriteIds() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const accessToken = useAuthStore((state) => state.accessToken);
  const enabled = userId !== null && accessToken !== null;
  return useQuery({
    // Le compte fait partie de la clé : un autre compte ne voit jamais les cœurs du précédent
    queryKey: [...IDS_PREFIX, userId],
    queryFn: () => DiscoveryApi.favoriteIds(),
    enabled,
    staleTime: 60_000,
  });
}

type Family = keyof FavoriteIds;

function patchIds(current: FavoriteIds | undefined, family: Family, id: number, on: boolean): FavoriteIds | undefined {
  if (!current) return current;
  const rest = current[family].filter((value) => value !== id);
  return { ...current, [family]: on ? [...rest, id] : rest };
}

/** Mise à jour optimiste des identifiants, retour arrière en cas d'erreur, rechargement des listes. */
function useIdsMutation<TVars extends { id: number; on: boolean }>(
  family: Family,
  request: (vars: TVars) => Promise<unknown>,
  extraInvalidate?: (vars: TVars) => unknown[][],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onMutate: async (vars: TVars) => {
      await queryClient.cancelQueries({ queryKey: IDS_PREFIX });
      const snapshots = queryClient.getQueriesData<FavoriteIds>({ queryKey: IDS_PREFIX });
      queryClient.setQueriesData<FavoriteIds>({ queryKey: IDS_PREFIX }, (current) => patchIds(current, family, vars.id, vars.on));
      return { snapshots };
    },
    onError: (_error, _vars, context) => {
      context?.snapshots.forEach(([key, data]) => queryClient.setQueryData(key, data));
    },
    onSettled: (_data, _error, vars) => {
      queryClient.invalidateQueries({ queryKey: ["favorites"] });
      for (const key of extraInvalidate?.(vars) ?? []) queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

/** Cœur d'un événement : `mutate({ id, on })`. */
export function useToggleEventFavorite() {
  return useIdsMutation<{ id: number; on: boolean }>("events", ({ id, on }) => DiscoveryApi.setEventFavorite(id, on));
}

/** Cœur d'un créneau de mission. */
export function useToggleSlotFavorite() {
  return useIdsMutation<{ id: number; on: boolean }>("slots", ({ id, on }) => DiscoveryApi.setSlotFavorite(id, on));
}

/** Suivi d'une association (id = identifiant de l'association). */
export function useToggleFollow() {
  return useIdsMutation<{ id: number; on: boolean }>(
    "organizations",
    ({ id, on }) => DiscoveryApi.setFollow(id, on),
    ({ id }) => [["club", id, "followers"]],
  );
}

export type FavoriteKind = "event" | "slot" | "organization";

/**
 * État et action d'un cœur / suivi pour une carte. Visiteur : l'action redirige vers la connexion
 * (retour sur la page courante). `fallback` = valeur renvoyée par l'API avant le chargement des ids.
 */
export function useFavoriteToggle(kind: FavoriteKind, id: number, fallback = false) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const ids = useFavoriteIds();
  const event = useToggleEventFavorite();
  const slot = useToggleSlotFavorite();
  const follow = useToggleFollow();
  const family: Family = kind === "event" ? "events" : kind === "slot" ? "slots" : "organizations";
  const active = ids.data ? ids.data[family].includes(id) : user ? fallback : false;
  const mutation = kind === "event" ? event : kind === "slot" ? slot : follow;

  const toggle = useCallback(() => {
    if (!user) {
      navigate("/login", { state: { from: `${location.pathname}${location.search}` } });
      return;
    }
    mutation.mutate({ id, on: !active });
  }, [user, navigate, location.pathname, location.search, mutation, id, active]);

  return { active, toggle, pending: mutation.isPending, error: mutation.isError };
}
