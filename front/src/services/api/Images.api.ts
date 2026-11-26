import type { AvatarImages, ClubImages, ImageAsset, StorageReport } from "../../interfaces/ImageAsset";
import { api } from "../utils/axios-client";

export type ClubImageKind = "logo" | "cover";

function form(file: File): FormData {
  const body = new FormData();
  body.append("file", file);
  return body;
}

const progress = (onProgress?: (ratio: number) => void) => ({
  skipNotFoundRedirect: true,
  onUploadProgress: (e: { loaded: number; total?: number }) => onProgress?.(e.total ? e.loaded / e.total : 0),
});

export class ImagesApi {
  static async clubImages(clubId: number): Promise<ClubImages> {
    const { data } = await api.get(`club/${clubId}/images`, { skipNotFoundRedirect: true });
    return data;
  }

  static async uploadClubImage(clubId: number, kind: ClubImageKind, file: File, onProgress?: (r: number) => void): Promise<ImageAsset> {
    const { data } = await api.post(`club/${clubId}/images/${kind}`, form(file), progress(onProgress));
    return data;
  }

  static async deleteClubImage(clubId: number, kind: ClubImageKind): Promise<void> {
    await api.delete(`club/${clubId}/images/${kind}`, { skipNotFoundRedirect: true });
  }

  static async deleteLegacyClubImages(clubId: number): Promise<{ deleted: number }> {
    const { data } = await api.delete(`club/${clubId}/images/legacy`, { skipNotFoundRedirect: true });
    return data;
  }

  static async avatar(): Promise<AvatarImages> {
    const { data } = await api.get("account/avatar", { skipNotFoundRedirect: true });
    return data;
  }

  static async uploadAvatar(file: File, onProgress?: (r: number) => void): Promise<ImageAsset> {
    const { data } = await api.post("account/avatar", form(file), progress(onProgress));
    return data;
  }

  static async deleteAvatar(): Promise<void> {
    await api.delete("account/avatar", { skipNotFoundRedirect: true });
  }

  static async storage(): Promise<StorageReport> {
    const { data } = await api.get("admin/storage", { skipNotFoundRedirect: true });
    return data;
  }
}
