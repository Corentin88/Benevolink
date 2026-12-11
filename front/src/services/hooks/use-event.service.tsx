import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EventApi, type EventPayload } from "../api/Event.api";
import type { EventStatus, IEvent, ManagedEventsResponse } from "../../interfaces/Event";
import { useAuthStore } from "../../store/auth.store";
import { refreshedAfterEventWrite } from "../../utils/event-cache";

function useInvalidateEvents() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      predicate: (query) => refreshedAfterEventWrite(query.queryKey),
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
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => EventApi.deleteEvent(id),
    // Listes rafraîchies, fiche supprimée jamais relue tant qu'elle est affichée (cf.
    // refreshedAfterEventWrite) mais marquée périmée : une visite ultérieure la relit (404).
    onSuccess: async (_data, id) => {
      await queryClient.cancelQueries({ queryKey: ["event", id] });
      await queryClient.invalidateQueries({ queryKey: ["event", id], refetchType: "none" });
      await queryClient.invalidateQueries({ predicate: (query) => refreshedAfterEventWrite(query.queryKey, id) });
    },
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

