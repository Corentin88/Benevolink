import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagesApi, type ClubImageKind } from "../api/Images.api";
import type { ImageSlot } from "../../interfaces/ImageAsset";

/** Rechargement toutes les 5 s tant qu'une image attend le verdict de l'antivirus. */
const hasPending = (data: { pending?: unknown } | undefined) => Boolean(data?.pending);

export function useClubImages(clubId: number, enabled = true) {
  return useQuery({
    queryKey: ["club-images", clubId],
    queryFn: () => ImagesApi.clubImages(clubId),
    enabled,
    refetchInterval: (query) => {
      const d = query.state.data;
      return d && (hasPending(d.logo) || hasPending(d.cover)) ? 5000 : false;
    },
  });
}

export function useClubImageActions(clubId: number) {
  const queryClient = useQueryClient();
  const reload = () => {
    queryClient.invalidateQueries({ queryKey: ["club-images", clubId] });
    queryClient.invalidateQueries({ queryKey: ["club"] });
  };
  return {
    upload: useMutation({
      mutationFn: ({ kind, file, onProgress }: { kind: ClubImageKind; file: File; onProgress?: (r: number) => void }) =>
        ImagesApi.uploadClubImage(clubId, kind, file, onProgress),
      onSuccess: reload,
    }),
    remove: useMutation({ mutationFn: (kind: ClubImageKind) => ImagesApi.deleteClubImage(clubId, kind), onSuccess: reload }),
    removeLegacy: useMutation({ mutationFn: () => ImagesApi.deleteLegacyClubImages(clubId), onSuccess: reload }),
  };
}

export function useAvatar(enabled = true) {
  return useQuery({
    queryKey: ["avatar"],
    queryFn: () => ImagesApi.avatar(),
    enabled,
    refetchInterval: (query) => (hasPending(query.state.data) ? 5000 : false),
  });
}

export function useAvatarActions() {
  const queryClient = useQueryClient();
  const reload = () => {
    queryClient.invalidateQueries({ queryKey: ["avatar"] });
    queryClient.invalidateQueries({ queryKey: ["profil"] });
    queryClient.invalidateQueries({ queryKey: ["account"] });
  };
  return {
    upload: useMutation({
      mutationFn: ({ file, onProgress }: { file: File; onProgress?: (r: number) => void }) => ImagesApi.uploadAvatar(file, onProgress),
      onSuccess: reload,
    }),
    remove: useMutation({ mutationFn: () => ImagesApi.deleteAvatar(), onSuccess: reload }),
  };
}

export function useStorageReport() {
  return useQuery({ queryKey: ["admin-storage"], queryFn: () => ImagesApi.storage(), staleTime: 60_000, retry: false });
}

export type { ImageSlot };
