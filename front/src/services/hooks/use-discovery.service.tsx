import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DiscoveryApi } from "../api/Discovery.api";
import { personalKey } from "./use-personal-space.service";
import { useAuthStore } from "../../store/auth.store";
import type { MapResponse, SearchCriteria, SearchResponse } from "../../interfaces/Discovery";
import { criteriaKey } from "../../utils/search-criteria";

const useUserId = () => useAuthStore((state) => state.user?.id ?? null);

/** Recherche (événements ou missions) ; requête annulée par TanStack dès que les critères changent. */
export function useDiscoverySearch(criteria: SearchCriteria, enabled = true) {
  const userId = useUserId();
  const page = criteria.page ?? 1;
  return useQuery<SearchResponse>({
    queryKey: ["discovery", "search", userId, criteriaKey(criteria), page],
    queryFn: ({ signal }) => DiscoveryApi.search(criteria, signal),
    placeholderData: keepPreviousData,
    enabled,
    staleTime: 30_000,
  });
}

/** Points de la carte (mêmes critères que la liste + zoom). */
export function useDiscoveryMap(criteria: SearchCriteria, zoom: number, enabled = true) {
  const userId = useUserId();
  return useQuery<MapResponse>({
    queryKey: ["discovery", "map", userId, criteriaKey(criteria), zoom],
    queryFn: ({ signal }) => DiscoveryApi.map({ ...criteria, page: undefined, limit: undefined, sort: undefined, zoom }, signal),
    placeholderData: keepPreviousData,
    enabled,
    staleTime: 30_000,
  });
}

export function useEventPreview(eventId: number | null) {
  return useQuery({
    queryKey: ["discovery", "preview", eventId],
    queryFn: () => DiscoveryApi.preview(eventId as number),
    enabled: eventId !== null,
    staleTime: 60_000,
    retry: false,
  });
}

export function useSimilarEvents(eventId: number, enabled = true) {
  const userId = useUserId();
  return useQuery({
    queryKey: ["discovery", "similar", userId, eventId],
    queryFn: () => DiscoveryApi.similar(eventId),
    enabled: enabled && eventId > 0,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Suggestions de la barre de recherche (≥ 2 caractères, requête précédente annulée). */
export function useSuggestions(q: string) {
  const text = q.trim();
  return useQuery({
    queryKey: ["discovery", "suggest", text],
    queryFn: ({ signal }) => DiscoveryApi.suggest(text, signal),
    enabled: text.length >= 2,
    staleTime: 60_000,
    retry: false,
  });
}

export function useOrganizationSearch(q: string) {
  const text = q.trim();
  return useQuery({
    queryKey: ["discovery", "organizations", text],
    queryFn: ({ signal }) => DiscoveryApi.organizations(text, signal),
    staleTime: 60_000,
    retry: false,
  });
}

/** Autocomplétion de lieu (≥ 3 caractères). */
export function useGeoSearch(q: string) {
  const text = q.trim();
  return useQuery({
    queryKey: ["geo", "search", text],
    queryFn: ({ signal }) => DiscoveryApi.geoSearch(text, signal),
    enabled: text.length >= 3,
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export interface HomePlace {
  lat?: number;
  lng?: number;
}

/** Accueil : sections prioritaires (lat/lng facultatifs, arrondis par l'API cliente). */
export function useHome(place: HomePlace) {
  const userId = useUserId();
  return useQuery({
    queryKey: ["discovery", "home", userId, place.lat ?? null, place.lng ?? null],
    queryFn: () => DiscoveryApi.home(place),
    staleTime: 60_000,
  });
}

/** Sections différées de l'accueil (clés `pending`). */
export function useHomeSections(keys: string[], place: HomePlace, enabled: boolean) {
  const userId = useUserId();
  return useQuery({
    queryKey: ["discovery", "home", "sections", userId, place.lat ?? null, place.lng ?? null, keys.join(",")],
    queryFn: () => DiscoveryApi.homeSections(keys, place),
    enabled: enabled && keys.length > 0,
    staleTime: 60_000,
  });
}

// ── Historique de recherche (compte connecté) ──
export function useSearchHistory(enabled: boolean) {
  const userId = useUserId();
  return useQuery({
    queryKey: personalKey(userId, "search-history"),
    queryFn: () => DiscoveryApi.searchHistory(),
    enabled: enabled && userId !== null,
    staleTime: 60_000,
  });
}

export function useSearchHistoryActions() {
  const userId = useUserId();
  const queryClient = useQueryClient();
  const reload = () => queryClient.invalidateQueries({ queryKey: personalKey(userId, "search-history") });
  return {
    add: useMutation({ mutationFn: (query: string) => DiscoveryApi.addSearchHistory(query), onSuccess: reload }),
    remove: useMutation({ mutationFn: (id: number) => DiscoveryApi.deleteSearchHistory(id), onSuccess: reload }),
    clear: useMutation({ mutationFn: () => DiscoveryApi.deleteSearchHistory(), onSuccess: reload }),
  };
}

export function useCreateSavedSearch() {
  const userId = useUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; criteria: Record<string, unknown> }) => DiscoveryApi.createSavedSearch(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: personalKey(userId, "saved-searches") }),
  });
}

// ── Galerie de l'événement (équipe) ──
export function useEventMedia(eventId: number) {
  return useQuery({
    queryKey: ["event-media", eventId],
    queryFn: () => DiscoveryApi.eventMedia(eventId),
    // Tant qu'une image est en analyse, la liste est rechargée toutes les 3 secondes
    refetchInterval: (query) => (query.state.data?.some((m) => m.status === "quarantined") ? 3000 : false),
  });
}

export function useEventMediaActions(eventId: number) {
  const queryClient = useQueryClient();
  const key = ["event-media", eventId];
  const reload = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ["event", eventId] });
  };
  return {
    upload: useMutation({
      mutationFn: ({ file, onProgress }: { file: File; onProgress?: (ratio: number) => void }) =>
        DiscoveryApi.uploadEventMedia(eventId, file, onProgress),
      onSuccess: reload,
    }),
    reorder: useMutation({ mutationFn: (ids: number[]) => DiscoveryApi.reorderEventMedia(eventId, ids), onSuccess: reload }),
    alt: useMutation({
      mutationFn: ({ id, alt }: { id: number; alt: string | null }) => DiscoveryApi.updateMedia(id, alt),
      onSuccess: reload,
    }),
    remove: useMutation({ mutationFn: (id: number) => DiscoveryApi.deleteMedia(id), onSuccess: reload }),
  };
}
