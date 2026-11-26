import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { preferredMapHome } from "../../utils/map-home";
import { DiscoveryApi } from "../api/Discovery.api";
import { useAuthStore } from "../../store/auth.store";
import type {
  DiscoveryPreferences,
  FavoriteTab,
  SavedSearch,
  SavedSearchAlert,
  UserPlace,
} from "../../interfaces/Discovery";

const useSessionUserId = () => {
  const userId = useAuthStore((state) => state.user?.id);
  const accessToken = useAuthStore((state) => state.accessToken);
  return userId && accessToken ? userId : null;
};

/** Toutes les données sont propres au compte : clé préfixée par son identifiant. */
export const personalKey = (userId: number | null, ...rest: unknown[]) => ["personal", userId, ...rest];

// ── Favoris ──
export function useFavoritesList<T>(tab: FavoriteTab, scope: "current" | "history", page: number) {
  const userId = useSessionUserId();
  return useQuery({
    // Préfixe "favorites" : invalidé par les cœurs et le suivi (use-favorites)
    queryKey: ["favorites", "list", userId, tab, scope, page],
    queryFn: () => DiscoveryApi.favorites<T>(tab, scope, page),
    enabled: userId !== null,
    placeholderData: keepPreviousData,
  });
}

// ── Recherches enregistrées ──
export function useSavedSearches() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: personalKey(userId, "saved-searches"),
    queryFn: () => DiscoveryApi.savedSearches(),
    enabled: userId !== null,
  });
}

export function useSavedSearchActions() {
  const userId = useSessionUserId();
  const queryClient = useQueryClient();
  const key = personalKey(userId, "saved-searches");
  const reload = () => queryClient.invalidateQueries({ queryKey: key });
  const replace = (saved: SavedSearch) =>
    queryClient.setQueryData<SavedSearch[]>(key, (list) => (list ?? []).map((s) => (s.id === saved.id ? saved : s)));

  return {
    reload,
    update: useMutation({
      mutationFn: (args: {
        id: number;
        version: number;
        name?: string;
        alert?: SavedSearchAlert;
        alertEmail?: boolean;
      }) => {
        const { id, ...body } = args;
        return DiscoveryApi.updateSavedSearch(id, body);
      },
      onSuccess: replace,
    }),
    duplicate: useMutation({ mutationFn: (id: number) => DiscoveryApi.duplicateSavedSearch(id), onSuccess: reload }),
    remove: useMutation({ mutationFn: (id: number) => DiscoveryApi.deleteSavedSearch(id), onSuccess: reload }),
    seen: useMutation({ mutationFn: (id: number) => DiscoveryApi.markSavedSearchSeen(id), onSuccess: reload }),
  };
}

// ── Lieux ──
export function useMyPlaces() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: personalKey(userId, "places"),
    queryFn: () => DiscoveryApi.places(),
    enabled: userId !== null,
  });
}

export function usePlaceActions() {
  const userId = useSessionUserId();
  const queryClient = useQueryClient();
  const reload = () => {
    queryClient.invalidateQueries({ queryKey: personalKey(userId, "places") });
    // L'accueil dépend du lieu principal
    queryClient.invalidateQueries({ queryKey: ["discovery", "home"] });
  };
  return {
    create: useMutation({
      mutationFn: (body: Omit<UserPlace, "id" | "isPrimary"> & { isPrimary?: boolean }) => DiscoveryApi.createPlace(body),
      onSuccess: reload,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: Partial<Omit<UserPlace, "id">> & { id: number }) => DiscoveryApi.updatePlace(id, body),
      onSuccess: reload,
    }),
    remove: useMutation({ mutationFn: (id: number) => DiscoveryApi.deletePlace(id), onSuccess: reload }),
  };
}

// ── Préférences de découverte ──
export function useDiscoveryPreferences() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: personalKey(userId, "preferences"),
    queryFn: () => DiscoveryApi.preferences(),
    enabled: userId !== null,
  });
}

export function useUpdateDiscoveryPreferences() {
  const userId = useSessionUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<DiscoveryPreferences>) => DiscoveryApi.updatePreferences(patch),
    onSuccess: (prefs) => {
      queryClient.setQueryData(personalKey(userId, "preferences"), prefs);
      queryClient.invalidateQueries({ queryKey: ["discovery", "home"] });
      queryClient.invalidateQueries({ queryKey: personalKey(userId, "search-history") });
    },
  });
}

export function useClearSearchHistory() {
  const userId = useSessionUserId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => DiscoveryApi.deleteSearchHistory(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: personalKey(userId, "search-history") }),
  });
}

/** Sections proposées à l'accueil (choix manuel) : liste des sections disponibles de l'API. */
export function useHomeAvailableSections() {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: personalKey(userId, "home-sections"),
    queryFn: async () => (await DiscoveryApi.home()).availableSections,
    enabled: userId !== null,
    staleTime: 60_000,
  });
}

/** Catalogue public (catégories de mission, etc.). */
export function useDiscoveryFilters() {
  return useQuery({
    queryKey: ["discovery", "filters"],
    queryFn: () => DiscoveryApi.filters(),
    staleTime: 10 * 60_000,
  });
}

// ── Engagements ──
export function useEngagementsCalendar(from: string, to: string, favorites: boolean) {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: personalKey(userId, "calendar", from, to, favorites),
    queryFn: () => DiscoveryApi.calendar({ from, to, favorites }),
    enabled: userId !== null,
    placeholderData: keepPreviousData,
  });
}

// ── Abonnés d'une association ──
export function useClubFollowers(organizationId: number) {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: ["club", organizationId, "followers", userId],
    queryFn: () => DiscoveryApi.followers(organizationId),
    enabled: Number.isFinite(organizationId),
  });
}

/**
 * Zone d'ouverture de la carte (lieu principal du compte). `ready` = la réponse est connue : la
 * carte n'est montée qu'ensuite, pour ne jamais recentrer après un déplacement de l'utilisateur.
 */
export function useMapHome() {
  const userId = useSessionUserId();
  const places = useMyPlaces();
  return {
    ready: userId === null || !places.isLoading,
    home: preferredMapHome(places.data),
  };
}
