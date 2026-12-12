import { useEffect, useId, useRef, useState } from "react";
import { Download, Eye, Flag, ShieldX, Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import LoadingState from "../ui/LoadingState";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { KindIcon } from "./AttachmentUploader";
import { ChatApi } from "../../services/api/Chat.api";
import { contentErrorMessage, useBlobUrl } from "../../services/chat/use-blob-url";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatSize, KIND_LABELS } from "../../utils/chat-files";
import type { ChatAttachment } from "../../interfaces/Chat";

/** Rendu différé : le contenu n'est demandé qu'à l'approche de l'écran. */
function useVisible() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const node = ref.current;
    if (!node || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisible(true);
    }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);
  return { ref, visible };
}

/** Miniature d'image disponible (blob local, chargé à l'approche de l'écran). */
export const Thumbnail = ({ attachment, className = "h-24 w-24" }: { attachment: ChatAttachment; className?: string }) => {
  const { ref, visible } = useVisible();
  const blob = useBlobUrl(attachment, true, visible && attachment.kind === "image");
  return (
    <div ref={ref} className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100 text-ink-muted ${className}`}>
      {blob.url ? (
        <img src={blob.url} alt={attachment.name} className="h-full w-full object-cover" />
      ) : blob.error ? (
        <span className="px-1 text-center text-[10px] leading-tight">Aperçu indisponible</span>
      ) : (
        <KindIcon kind={attachment.kind} />
      )}
    </div>
  );
};

/**
 * Aperçu d'un PDF (7j) : le serveur délivre une URL courte (60 s) sur l'origine de l'API, mise telle quelle
 * dans l'iframe. Aucun blob PDF n'est créé dans l'origine du front.
 */
function usePdfPreviewUrl(attachmentId: number, enabled: boolean) {
  const [state, setState] = useState<{ id: number; url: string | null; error: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    ChatApi.previewAttachment(attachmentId)
      .then((preview) => !cancelled && setState({ id: attachmentId, url: preview.url, error: "" }))
      .catch((cause) => !cancelled && setState({ id: attachmentId, url: null, error: contentErrorMessage(cause) }));
    return () => {
      cancelled = true;
    };
  }, [attachmentId, enabled]);
  const current = enabled && state?.id === attachmentId ? state : null;
  return { url: current?.url ?? null, error: current?.error ?? "", loading: enabled && current === null };
}

/** Aperçu plein écran : image (visionneuse, blob) ou PDF (iframe sur l'URL de l'API). */
export const AttachmentPreviewModal = ({ attachment, onClose }: { attachment: ChatAttachment; onClose: () => void }) => {
  const titleId = useId();
  const isPdf = attachment.kind === "pdf";
  const imageBlob = useBlobUrl(attachment, true, !isPdf);
  const pdf = usePdfPreviewUrl(attachment.id, isPdf && attachment.status === "available");
  const blob = isPdf ? pdf : imageBlob;
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    setError("");
    try {
      await ChatApi.download(attachment);
    } catch (cause) {
      setError(contentErrorMessage(cause));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush>
      <ModalHeader titleId={titleId} title={attachment.name} subtitle={`${KIND_LABELS[attachment.kind]} · ${formatSize(attachment.size)}`} onClose={onClose} />
      <ModalBody className="flex min-h-48 flex-col items-center justify-center gap-3">
        {blob.loading ? (
          <LoadingState label="Chargement de l'aperçu…" className="py-8" />
        ) : blob.error ? (
          <Alert>{blob.error}</Alert>
        ) : blob.url && attachment.kind === "image" ? (
          <img src={blob.url} alt={attachment.name} className="max-h-[70vh] max-w-full rounded-lg object-contain" />
        ) : blob.url ? (
          // URL de l'origine de l'API (60 s) : le PDF n'est jamais servi depuis l'origine du front. Repli : « Télécharger ».
          <iframe src={blob.url} title={`Aperçu du PDF ${attachment.name}`} className="h-[70vh] w-full rounded-lg border border-line" />
        ) : null}
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose}>
          Fermer
        </Button>
        <Button fullWidth loading={downloading} icon={<Download className="h-4 w-4" />} onClick={download}>
          Télécharger
        </Button>
      </ModalFooter>
    </Modal>
  );
};

interface CardProps {
  attachment: ChatAttachment;
  /** Suppression possible (fichier de l'utilisateur, salon ouvert) */
  canDelete: boolean;
  onDeleted: (attachment: ChatAttachment) => void;
  /** Modération (7h) : retrait motivé par l'équipe, signalement par tout participant */
  canRemove?: boolean;
  onRemove?: (attachment: ChatAttachment) => void;
  onReport?: (attachment: ChatAttachment) => void;
}

/** Pièce jointe d'un message, selon son statut serveur (rien n'est chargé hors `available`). */
export const AttachmentCard = ({ attachment, canDelete, onDeleted, canRemove, onRemove, onReport }: CardProps) => {
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      await ChatApi.download(attachment);
    } catch (cause) {
      setError(contentErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await ChatApi.deleteAttachment(attachment.id);
      setConfirm(false);
      onDeleted(attachment);
    } catch (cause) {
      setConfirm(false);
      setError(getApiErrorMessage(cause, "Le fichier n'a pas pu être supprimé."));
    } finally {
      setBusy(false);
    }
  };

  const deleteButton = canDelete && (
    <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirm(true)} aria-label={`Supprimer ${attachment.name}`}>
      Supprimer
    </Button>
  );

  const moderationButtons = (
    <>
      {canRemove && onRemove && (
        <Button size="sm" variant="ghost" icon={<ShieldX className="h-3.5 w-3.5" />} onClick={() => onRemove(attachment)} aria-label={`Retirer ${attachment.name}`}>
          Retirer
        </Button>
      )}
      {onReport && (
        <Button size="sm" variant="ghost" icon={<Flag className="h-3.5 w-3.5" />} onClick={() => onReport(attachment)} aria-label={`Signaler ${attachment.name}`}>
          Signaler
        </Button>
      )}
    </>
  );

  const body = (() => {
    if (attachment.status === "scanning")
      return (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-gray-50 p-2.5 opacity-80">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-ink-subtle">
            <KindIcon kind={attachment.kind} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink-muted">{attachment.name}</p>
            <Badge tone="info">Analyse antivirus en cours</Badge>
          </div>
          {deleteButton}
        </div>
      );
    if (attachment.status === "rejected")
      return (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
            <KindIcon kind={attachment.kind} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{attachment.name}</p>
            <p className="text-xs text-red-700">Fichier refusé{attachment.rejectReason ? ` : ${attachment.rejectReason}` : ""}</p>
          </div>
        </div>
      );
    if (attachment.status !== "available")
      return <p className="rounded-xl border border-dashed border-line-strong px-3 py-2 text-xs italic text-ink-subtle">Fichier supprimé</p>;

    if (attachment.kind === "image")
      return (
        <div className="flex flex-col items-start gap-1">
          <button
            type="button"
            onClick={() => setPreview(true)}
            aria-label={`Agrandir l'image ${attachment.name}`}
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <Thumbnail attachment={attachment} className="h-28 w-28 sm:h-32 sm:w-32" />
          </button>
          <div className="flex flex-wrap items-center gap-1 text-xs text-ink-subtle">
            <span className="max-w-40 truncate">{attachment.name}</span>
            <span>· {formatSize(attachment.size)}</span>
            {deleteButton}
            {moderationButtons}
          </div>
        </div>
      );

    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-2.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <KindIcon kind={attachment.kind} />
        </span>
        <div className="min-w-0 flex-1 basis-32">
          <p className="truncate text-sm font-medium text-ink" title={attachment.name}>
            {attachment.name}
          </p>
          <p className="text-xs text-ink-subtle">
            {KIND_LABELS[attachment.kind]} · {formatSize(attachment.size)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {attachment.kind === "pdf" && attachment.previewable && (
            <Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setPreview(true)} aria-label={`Aperçu de ${attachment.name}`}>
              Aperçu
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" />} loading={busy} onClick={download} aria-label={`Télécharger ${attachment.name}`}>
            Télécharger
          </Button>
          {deleteButton}
          {moderationButtons}
        </div>
      </div>
    );
  })();

  return (
    <li className={attachment.kind === "image" && attachment.status === "available" ? "min-w-0" : "w-full min-w-0 max-w-md"}>
      {body}
      {error && (
        <Alert className="mt-1" tone="error">
          {error}
        </Alert>
      )}
      {preview && <AttachmentPreviewModal attachment={attachment} onClose={() => setPreview(false)} />}
      <ConfirmDialog
        isOpen={confirm}
        title="Supprimer ce fichier ?"
        message={`« ${attachment.name} » sera retiré de la conversation pour tous les participants.`}
        confirmLabel="Supprimer"
        tone="danger"
        loading={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
      />
    </li>
  );
};

/** Grille des pièces jointes d'un message. */
export const MessageAttachments = ({
  attachments,
  userId,
  canDelete,
  onDeleted,
  canRemove,
  onRemove,
  onReport,
}: {
  attachments: ChatAttachment[];
  userId: number | null;
  canDelete: boolean;
  onDeleted: (attachment: ChatAttachment) => void;
  canRemove?: (attachment: ChatAttachment) => boolean;
  onRemove?: (attachment: ChatAttachment) => void;
  onReport?: (attachment: ChatAttachment) => void;
}) => (
  <ul className="mt-1 flex flex-wrap items-start gap-2" aria-label="Pièces jointes">
    {attachments.map((attachment) => (
      <AttachmentCard
        key={attachment.id}
        attachment={attachment}
        canDelete={canDelete && userId !== null && attachment.uploaderId === userId && attachment.status !== "rejected"}
        onDeleted={onDeleted}
        canRemove={attachment.status === "available" && !!canRemove?.(attachment)}
        onRemove={onRemove}
        onReport={attachment.status === "available" ? onReport : undefined}
      />
    ))}
  </ul>
);
