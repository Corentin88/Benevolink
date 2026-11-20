import { useId, useState } from "react";
import { Download, Eye, MessageSquare, ShieldX, Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import ReasonDialog from "../admin/ReasonDialog";
import FilterChips from "../ui/FilterChips";
import SearchField from "../ui/SearchField";
import { AttachmentPreviewModal, Thumbnail } from "./AttachmentView";
import { KindIcon } from "./AttachmentUploader";
import { PanelShell, QueryState } from "./ConversationPanels";
import { ChatApi } from "../../services/api/Chat.api";
import { contentErrorMessage } from "../../services/chat/use-blob-url";
import { useDebounced, useInvalidateModeration, useRoomAttachments } from "../../services/hooks/use-chat.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatSize, KIND_LABELS } from "../../utils/chat-files";
import { dateTimeLabel, uploaderName } from "../../utils/chat";
import { REASON_MAX, REASON_MIN } from "../../utils/chat-moderation";
import type { AttachmentKindFilter, ChatAttachment } from "../../interfaces/Chat";

const KIND_OPTIONS: { value: AttachmentKindFilter; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "image", label: "Images" },
  { value: "pdf", label: "PDF" },
  { value: "document", label: "Documents" },
  { value: "spreadsheet", label: "Tableurs" },
  { value: "presentation", label: "Présentations" },
  { value: "text", label: "Texte" },
];

interface FilesPanelProps {
  roomId: number;
  userId: number | null;
  /** Salon ouvert et écriture autorisée : suppression de ses propres fichiers */
  canDelete: boolean;
  onClose: () => void;
  onJumpTo: (messageId: number) => void;
}

/** Fichiers partagés du salon : recherche, filtres par type, « Mes fichiers », pagination. */
export const FilesPanel = ({ roomId, userId, canDelete, onClose, onJumpTo }: FilesPanelProps) => {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<AttachmentKindFilter>("all");
  const [mine, setMine] = useState(false);
  const [preview, setPreview] = useState<ChatAttachment | null>(null);
  const [toDelete, setToDelete] = useState<ChatAttachment | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [toRemove, setToRemove] = useState<ChatAttachment | null>(null);
  const [removeError, setRemoveError] = useState("");
  const invalidate = useInvalidateModeration();
  const mineId = useId();
  const q = useDebounced(text.trim(), 350);
  const query = useRoomAttachments(roomId, { q, kind, mine });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  const download = async (attachment: ChatAttachment) => {
    setBusy(attachment.id);
    setError("");
    try {
      await ChatApi.download(attachment);
    } catch (cause) {
      setError(contentErrorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    setBusy(toDelete.id);
    setError("");
    try {
      await ChatApi.deleteAttachment(toDelete.id);
      await query.refetch();
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Le fichier n'a pas pu être supprimé."));
    } finally {
      setBusy(null);
      setToDelete(null);
    }
  };

  const moderate = async (reason: string) => {
    if (!toRemove) return;
    setBusy(toRemove.id);
    setRemoveError("");
    try {
      await ChatApi.moderationRemoveAttachment(toRemove.id, reason);
      setToRemove(null);
      invalidate();
      await query.refetch();
    } catch (cause) {
      setRemoveError(getApiErrorMessage(cause, "Le retrait a échoué."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <PanelShell title="Fichiers partagés" subtitle="Fichiers disponibles dans les messages de la conversation" onClose={onClose}>
      <SearchField value={text} onChange={setText} label="Rechercher un fichier par nom" placeholder="Nom du fichier" />
      <FilterChips label="Type de fichier" options={KIND_OPTIONS} value={kind} onChange={setKind} />
      {userId !== null && (
        <label htmlFor={mineId} className="flex items-center gap-2 text-sm text-ink">
          <input
            id={mineId}
            type="checkbox"
            checked={mine}
            onChange={(event) => setMine(event.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          Mes fichiers
        </label>
      )}
      {error && <Alert>{error}</Alert>}
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={items.length === 0}
        emptyText={q || kind !== "all" || mine ? "Aucun fichier ne correspond à ces critères." : "Aucun fichier partagé pour l'instant."}
      >
        <ul className="flex flex-col gap-2" aria-label="Fichiers partagés">
          {items.map((attachment) => {
            const own = userId !== null && attachment.uploaderId === userId;
            return (
              <li key={attachment.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-2.5">
                {attachment.kind === "image" ? (
                  <Thumbnail attachment={attachment} className="h-12 w-12" />
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <KindIcon kind={attachment.kind} />
                  </span>
                )}
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-medium text-ink" title={attachment.name}>
                    {attachment.name}
                  </p>
                  <p className="text-xs text-ink-subtle">
                    {KIND_LABELS[attachment.kind]} · {formatSize(attachment.size)} · {dateTimeLabel(attachment.createdAt)}
                    {" · Déposé par "}{own ? "vous" : uploaderName(attachment.uploader ?? null)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {attachment.previewable && (
                    <Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setPreview(attachment)} aria-label={`Aperçu de ${attachment.name}`}>
                      Aperçu
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" icon={<Download className="h-3.5 w-3.5" />} loading={busy === attachment.id && !toDelete} onClick={() => void download(attachment)} aria-label={`Télécharger ${attachment.name}`}>
                    Télécharger
                  </Button>
                  {attachment.messageId !== null && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<MessageSquare className="h-3.5 w-3.5" />}
                      onClick={() => {
                        onJumpTo(attachment.messageId as number);
                        onClose();
                      }}
                      aria-label={`Voir le message de ${attachment.name}`}
                    >
                      Voir le message
                    </Button>
                  )}
                  {attachment.moderatable && !own && (
                    <Button size="sm" variant="ghost" icon={<ShieldX className="h-3.5 w-3.5" />} onClick={() => { setRemoveError(""); setToRemove(attachment); }} aria-label={`Retirer ${attachment.name}`}>
                      Retirer
                    </Button>
                  )}
                  {own && canDelete && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setToDelete(attachment)} aria-label={`Supprimer ${attachment.name}`}>
                      Supprimer
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {query.hasNextPage && (
          <Button variant="secondary" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            Charger plus
          </Button>
        )}
      </QueryState>
      {toRemove && (
        <ReasonDialog
          title="Retirer ce fichier"
          message={`« ${toRemove.name} » sera retiré de la conversation pour tous. Le motif est conservé et visible de son auteur.`}
          confirmLabel="Retirer"
          tone="danger"
          reasonLabel={`Motif (obligatoire, ${REASON_MIN} à ${REASON_MAX} caractères, communiqué à l'auteur)`}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          loading={busy === toRemove.id}
          error={removeError || null}
          onConfirm={(reason) => void moderate(reason)}
          onClose={() => setToRemove(null)}
        />
      )}
      {preview && <AttachmentPreviewModal attachment={preview} onClose={() => setPreview(null)} />}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Supprimer ce fichier ?"
        message={toDelete ? `« ${toDelete.name} » sera retiré de la conversation pour tous les participants.` : undefined}
        confirmLabel="Supprimer"
        tone="danger"
        loading={busy !== null && toDelete !== null}
        onConfirm={() => void remove()}
        onCancel={() => setToDelete(null)}
      />
    </PanelShell>
  );
};
