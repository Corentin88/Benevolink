import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EventApi, type EventPayload, type HomePageResponse } from "../api/Event.api";
import type { EventStatus, IEvent, ManagedEventsResponse } from "../../interfaces/Event";
import { useAuthStore } from "../../store/auth.store";

/** Racines des clés de cache événements : toute écriture rafraîchit listes et fiches. */
const EVENT_KEY_ROOTS = ["event", "events", "homePage", "page"];

function useInvalidateEvents() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: (query) => EVENT_KEY_ROOTS.includes(String(query.queryKey[0])),
    });
}

/** Création d'un brouillon (jamais publié automatiquement). Erreurs gérées par l'appelant. */
export function useCreateEvent() {
  const invalidate = useInvalidateEvents();
  return useMutation({
    mutationFn: (payload: EventPayload) => EventApi.createEvent(payload),
    onSuccess: invalidate,
  });
}

export function usePatchEvent(id: number) {
  const invalidate = useInvalidateEvents();
  return useMutation({
    mutationFn: (payload: EventPayload) => EventApi.patchEvent(payload, id),
    onSuccess: invalidate,
  });
}

export function usePublishEvent() {
  const invalidate = useInvalidateEvents();
  return useMutation({
    mutationFn: (id: number) => EventApi.publishEvent(id),
    onSuccess: invalidate,
  });
}

export function useCancelEvent() {
  const invalidate = useInvalidateEvents();
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => EventApi.cancelEvent(id, reason),
    onSuccess: invalidate,
  });
}

export function useCloseEvent() {
  const invalidate = useInvalidateEvents();
  return useMutation({
    mutationFn: (id: number) => EventApi.closeEvent(id),
    onSuccess: invalidate,
  });
}

export function useDeleteEvent() {
  const invalidate = useInvalidateEvents();
  return useMutation({
    mutationFn: (id: number) => EventApi.deleteEvent(id),
    onSuccess: invalidate,
  });
}

export function useManagedEvents(filters: { status?: EventStatus; organizationId?: number }) {
  return useQuery<ManagedEventsResponse>({
    queryKey: ["events", "managed", filters],
    queryFn: () => EventApi.managedEvents(filters),
    refetchOnWindowFocus: false,
    retry: false,
  })
}

export function useHomePage() {
  const user = useAuthStore((state) => state.user)
  return useQuery<HomePageResponse>({
    queryKey: ["homePage", user],
    queryFn: () => EventApi.EventHomePage(),
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}

export function usePage(page: number) {
  return useQuery<{ Event: IEvent[], totalPages: number }>({
    queryKey: ["page", page],
    queryFn: () => EventApi.EventPage(page),
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}

export function useOneEvent(id: number) {
  const user = useAuthStore((state) => state.user)
  return useQuery<IEvent>({
    // Réponse dépendante du compte (vue équipe : historique, contrôle de publication)
    queryKey: ["event", id, user?.id ?? null],
    queryFn: () => EventApi.OneEvent(id),
    enabled: id > 0,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 60 * 1000,
  })
}

export function useMapEvents() {
  return useQuery<IEvent[]>({
    queryKey: ["events", "map"],
    queryFn: () => EventApi.EventMap(),
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}
