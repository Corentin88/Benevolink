import { useEffect, useState } from "react";
import { ChatApi } from "../api/Chat.api";
import { getApiErrorMessage, getApiErrorStatus } from "../utils/api-error";
import { SCANNING_MESSAGE } from "../../utils/chat-files";
import type { ChatAttachment } from "../../interfaces/Chat";

interface BlobState {
  /** Pièce jointe pour laquelle `url` / `error` ont été calculés */
  key: string;
  url: string | null;
  error: string;
}

export function contentErrorMessage(error: unknown): string {
  return getApiErrorStatus(error) === 409
    ? SCANNING_MESSAGE
    : getApiErrorMessage(error, "Le fichier n'a pas pu être chargé.");
}

/**
 * Charge le contenu d'une pièce jointe DISPONIBLE avec le jeton de session (aucune URL publique)
 * et en fait une URL `blob:` locale, révoquée au démontage ou au changement de fichier.
 * Rien n'est chargé tant que `status !== "available"` ou que `enabled` est faux.
 */
export function useBlobUrl(attachment: Pick<ChatAttachment, "id" | "status" | "mime"> | null, inline: boolean, enabled = true) {
  const [state, setState] = useState<BlobState | null>(null);
  const id = attachment?.id ?? null;
  const mime = attachment?.mime ?? "";
  const active = enabled && id !== null && attachment?.status === "available";
  const key = `${id}:${inline}`;

  useEffect(() => {
    if (!active || id === null) return;
    let cancelled = false;
    let created: string | null = null;
    ChatApi.attachmentContent(id, inline)
      .then((blob) => {
        if (cancelled) return;
        // Type imposé par la fiche (jamais celui d'une réponse inattendue) : un aperçu ne peut pas être du HTML
        created = URL.createObjectURL(inline && mime ? new Blob([blob], { type: mime }) : blob);
        setState({ key, url: created, error: "" });
      })
      .catch((error) => {
        if (!cancelled) setState({ key, url: null, error: contentErrorMessage(error) });
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [active, id, inline, mime, key]);

  const current = active && state?.key === key ? state : null;
  return {
    url: current?.url ?? null,
    error: current?.error ?? "",
    loading: active && current === null,
  };
}
