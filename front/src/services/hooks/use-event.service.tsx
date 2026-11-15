import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateEventData } from "../../pages/CreateEvenement";
import { EventApi, type HomePageResponse } from "../api/Event.api";
import type { IEvent } from "../../interfaces/Event";
import { useAuthStore } from "../../store/auth.store";

export function useCreateEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateEventData) => EventApi.createEvent(payload),

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
    },
    onError: (error) => {
      alert(error);
    },
  });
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
  return useQuery<IEvent>({
    queryKey: ["event", id],
    queryFn: () => EventApi.OneEvent(id),
    enabled: id > 0,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
}

export function usePatchEvent(id: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: unknown) => EventApi.patchEvent(payload, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      queryClient.invalidateQueries({ queryKey: ["event", id] });
    },
    onError: (error) => {
      alert(error);
    },
  });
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
