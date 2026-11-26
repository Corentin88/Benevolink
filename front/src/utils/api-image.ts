import { API_URL } from "../services/utils/api-url";
import { apiImageUrl, avatarUrl, srcSet } from "./image-src";

/** Raccourcis liés à `API_URL` (la logique pure est dans `image-src.ts`). */
export const imageUrl = (src: string, width: number) => apiImageUrl(API_URL, src, width);
export const imageSrcSet = (src: string, variants: number[]) => srcSet(API_URL, src, variants);
export const avatarSrc = (profilPicture: string | null | undefined) => avatarUrl(API_URL, profilPicture);
