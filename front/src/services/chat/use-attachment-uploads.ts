import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChatApi } from "../api/Chat.api";
import { chatSocket } from "./chat-socket";
import { getApiErrorMessage, getApiErrorStatus } from "../utils/api-error";
import { prepareImage } from "../../utils/chat-image";
import {
  checkCount,
  checkFormat,
  checkQuotas,
  checkSize,
  IMAGE_SOURCE_MAX_BYTES,
  isResizableImage,
  kindOfFileName,
  UPLOAD_PARALLEL,
  uploadsReady,
  type UploadStatus,
} from "../../utils/chat-files";
import type { ChatAttachment, ChatAttachmentKind, ChatAttachmentQuota } from "../../interfaces/Chat";

export interface UploadEntry {
  key: string;
  name: string;
  size: number;
  kind: ChatAttachmentKind | null;
  /** URL `blob:` locale du fichier choisi (images) : jamais envoyée au serveur */
  previewUrl: string | null;
  status: UploadStatus;
  progress: number;
  detail: string | null;
  attachmentId: number | null;
}

let keyCounter = 0;
const POLL_MS = 4_000;

const isPendingBytes = (e: UploadEntry) => e.status === "processing" || e.status === "queued" || e.status === "uploading";

function uploadErrorMessage(error: unknown): string {
  if (getApiErrorStatus(error) === 413) return "Fichier trop volumineux ou quota dépassé.";
  return getApiErrorMessage(error, "Le téléversement a échoué.");
}

/**
 * Fichiers en cours de préparation / téléversement pour un message ou une annonce.
 * Images réduites côté navigateur, contrôles avant envoi, 2 requêtes en parallèle, un fichier par
 * requête. Un fichier n'est « disponible » que sur le statut serveur `available` (socket
 * `attachment:updated`, sinon relevé périodique tant qu'une analyse est en cours).
 */
export function useAttachmentUploads(roomId: number, quota: ChatAttachmentQuota | undefined) {
  const queryClient = useQueryClient();
  const [entries, setEntries] = useState<UploadEntry[]>([]);
  const entriesRef = useRef<UploadEntry[]>([]);
  const files = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const started = useRef(new Set<string>());
  const quotaRef = useRef(quota);
  useEffect(() => {
    quotaRef.current = quota;
  });

  const commit = useCallback((update: (current: UploadEntry[]) => UploadEntry[]) => {
    entriesRef.current = update(entriesRef.current);
    setEntries(entriesRef.current);
  }, []);
  const patch = useCallback(
    (key: string, changes: Partial<UploadEntry>) =>
      commit((current) => current.map((e) => (e.key === key ? { ...e, ...changes } : e))),
    [commit],
  );
  const refreshQuota = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: ["chat", "attachment-quota"] }),
    [queryClient],
  );

  const applyServerState = useCallback(
    (attachment: ChatAttachment) => {
      const entry = entriesRef.current.find((e) => e.attachmentId === attachment.id);
      if (!entry) return;
      if (attachment.status === "available") patch(entry.key, { status: "available", progress: 100, detail: null });
      else if (attachment.status === "rejected")
        patch(entry.key, { status: "rejected", detail: attachment.rejectReason ?? "fichier non conforme" });
      else if (attachment.status === "deleted") patch(entry.key, { status: "error", detail: "fichier supprimé" });
    },
    [patch],
  );

  const forget = useCallback((key: string) => {
    files.current.delete(key);
    controllers.current.delete(key);
    started.current.delete(key);
  }, []);

  const start = useCallback(
    (key: string) => {
      const file = files.current.get(key);
      if (!file) return;
      const controller = new AbortController();
      controllers.current.set(key, controller);
      patch(key, { status: "uploading", progress: 0, detail: null });
      ChatApi.upload(roomId, file, (progress) => patch(key, { progress }), controller.signal)
        .then((attachment) => {
          if (!entriesRef.current.some((e) => e.key === key)) {
            // Retiré pendant l'envoi : on ne laisse pas de fichier orphelin
            void ChatApi.deleteAttachment(attachment.id).catch(() => undefined);
            return;
          }
          patch(key, {
            attachmentId: attachment.id,
            progress: 100,
            status: attachment.status === "available" ? "available" : attachment.status === "rejected" ? "rejected" : "scanning",
            detail: attachment.rejectReason,
          });
          refreshQuota();
        })
        .catch((error) => {
          if (controller.signal.aborted) return;
          patch(key, { status: "error", detail: uploadErrorMessage(error) });
          started.current.delete(key);
        })
        .finally(() => controllers.current.delete(key));
    },
    [roomId, patch, refreshQuota],
  );

  // File d'envoi : 2 requêtes simultanées au plus
  useEffect(() => {
    let slots = UPLOAD_PARALLEL - entries.filter((e) => e.status === "uploading").length;
    for (const entry of entries) {
      if (slots <= 0) break;
      if (entry.status === "queued" && !started.current.has(entry.key)) {
        started.current.add(entry.key);
        slots -= 1;
        start(entry.key);
      }
    }
  }, [entries, start]);

  // Résultat de l'analyse : socket, puis relevé périodique de secours
  useEffect(() => {
    const off = chatSocket.on<{ roomId: number; attachmentId: number }>("attachment:updated", (payload) => {
      if (payload.roomId !== roomId) return;
      if (!entriesRef.current.some((e) => e.attachmentId === payload.attachmentId)) return;
      ChatApi.attachment(payload.attachmentId).then(applyServerState).catch(() => undefined);
    });
    return () => {
      off();
    };
  }, [roomId, applyServerState]);

  const scanning = entries.some((e) => e.status === "scanning");
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => {
      for (const entry of entriesRef.current)
        if (entry.status === "scanning" && entry.attachmentId !== null)
          ChatApi.attachment(entry.attachmentId).then(applyServerState).catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [scanning, applyServerState]);

  // Démontage : annule les envois en cours et libère les aperçus (les fichiers déjà téléversés restent côté serveur)
  useEffect(
    () => () => {
      controllers.current.forEach((c) => c.abort());
      entriesRef.current.forEach((e) => e.previewUrl && URL.revokeObjectURL(e.previewUrl));
    },
    [],
  );

  /** Ajoute des fichiers choisis ; renvoie les messages d'erreur des fichiers refusés. */
  const add = useCallback(
    async (chosen: File[]): Promise<string[]> => {
      const rules = quotaRef.current;
      if (!rules) return ["Les pièces jointes ne sont pas disponibles pour le moment."];
      const errors: string[] = [];
      for (const original of chosen) {
        const formatError = checkFormat(original.name, rules.formats);
        const countError = checkCount(original.name, entriesRef.current.length, rules.filesPerMessage);
        if (formatError || countError) {
          errors.push((formatError ?? countError) as string);
          continue;
        }
        const resizable = isResizableImage(original.type);
        if (resizable && original.size > IMAGE_SOURCE_MAX_BYTES) {
          errors.push(`« ${original.name} » est trop lourde pour être préparée (40 Mo maximum avant réduction).`);
          continue;
        }
        const key = `up-${++keyCounter}`;
        const entry: UploadEntry = {
          key,
          name: original.name,
          size: original.size,
          kind: kindOfFileName(original.name),
          previewUrl: null,
          status: resizable ? "processing" : "queued",
          progress: 0,
          detail: null,
          attachmentId: null,
        };
        if (!resizable) {
          const sizeError =
            checkSize(original.name, original.size, rules.fileMax) ??
            checkQuotas(
              original.name,
              original.size,
              rules,
              entriesRef.current.filter(isPendingBytes).reduce((sum, e) => sum + e.size, 0),
            );
          if (sizeError) {
            errors.push(sizeError);
            continue;
          }
          files.current.set(key, original);
          commit((current) => [...current, entry]);
          continue;
        }
        // Image : réservation de la place, puis réduction avant les contrôles de taille
        commit((current) => [...current, entry]);
        const prepared = await prepareImage(original);
        if (!entriesRef.current.some((e) => e.key === key)) continue;
        const pendingBytes = entriesRef.current.filter((e) => e.key !== key && isPendingBytes(e)).reduce((sum, e) => sum + e.size, 0);
        const sizeError =
          checkSize(prepared.name, prepared.size, rules.fileMax) ?? checkQuotas(prepared.name, prepared.size, rules, pendingBytes);
        if (sizeError) {
          commit((current) => current.filter((e) => e.key !== key));
          errors.push(sizeError);
          continue;
        }
        files.current.set(key, prepared);
        patch(key, { name: prepared.name, size: prepared.size, previewUrl: URL.createObjectURL(prepared), status: "queued" });
      }
      return errors;
    },
    [commit, patch],
  );

  /** Retire un fichier : DELETE s'il est déjà téléversé, sinon abandon de l'envoi. */
  const remove = useCallback(
    async (key: string): Promise<string | null> => {
      const entry = entriesRef.current.find((e) => e.key === key);
      if (!entry) return null;
      controllers.current.get(key)?.abort();
      let failure: string | null = null;
      if (entry.attachmentId !== null) {
        try {
          await ChatApi.deleteAttachment(entry.attachmentId);
          refreshQuota();
        } catch (error) {
          if (getApiErrorStatus(error) !== 404) failure = getApiErrorMessage(error, "Le fichier n'a pas pu être supprimé.");
        }
      }
      if (failure) return failure;
      if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      forget(key);
      commit((current) => current.filter((e) => e.key !== key));
      return null;
    },
    [commit, forget, refreshQuota],
  );

  const retry = useCallback(
    (key: string) => {
      started.current.delete(key);
      patch(key, { status: "queued", progress: 0, detail: null });
    },
    [patch],
  );

  /** Après envoi du message : les fichiers appartiennent au message, rien à supprimer. */
  const clear = useCallback(() => {
    entriesRef.current.forEach((e) => {
      if (e.previewUrl) URL.revokeObjectURL(e.previewUrl);
      forget(e.key);
    });
    commit(() => []);
  }, [commit, forget]);

  const attachmentIds = entries.flatMap((e) => (e.attachmentId !== null ? [e.attachmentId] : []));
  return {
    entries,
    add,
    remove,
    retry,
    clear,
    attachmentIds,
    hasFiles: entries.length > 0,
    ready: uploadsReady(entries.map((e) => e.status)),
    busy: entries.some((e) => isPendingBytes(e)),
  };
}

export type AttachmentUploads = ReturnType<typeof useAttachmentUploads>;
