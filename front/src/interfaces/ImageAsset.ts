/** Image téléversée (logo, couverture, avatar) telle que renvoyée par l'API. */
export type ImageAssetStatus = "available" | "quarantined" | "infected" | "rejected";

export interface ImageAsset {
  id: number;
  purpose: string;
  status: ImageAssetStatus;
  /** « /images/<clé> » (sans largeur) ; null tant que l'image n'est pas en service */
  src: string | null;
  variants: number[];
  width: number | null;
  height: number | null;
  rejectedReason: string | null;
}

/** Une image en service et, éventuellement, son remplaçante en cours d'analyse. */
export interface ImageSlot {
  active: ImageAsset | null;
  pending: ImageAsset | null;
}

export interface ClubImages {
  logo: ImageSlot;
  cover: ImageSlot;
  /** Nombre d'anciennes images par URL externe */
  legacyCount: number;
  rules: { logo: number; cover: number };
}

export interface AvatarImages extends ImageSlot {
  maxBytes: number;
}

/** Image publique d'une association (logo / couverture) dans les fiches et listes. */
export interface PublicImage {
  id: number;
  src: string;
  variants: number[];
  width: number | null;
  height: number | null;
}

export interface StorageReport {
  disk: { totalBytes: number; freeBytes: number; usedBytes: number; usedPercent: number; threshold: number; alert: boolean };
  usage: {
    eventGallery: number;
    organizationAndAvatarImages: number;
    chatAttachments: number;
    moderationEvidence: number;
    justificationsInDatabase: { files: number; bytes: number };
  };
}
