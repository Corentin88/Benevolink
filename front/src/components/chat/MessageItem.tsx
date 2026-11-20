import { memo, useMemo, useState, type ReactNode } from "react";
import { Check, CheckCheck, CornerUpLeft, Flag, Megaphone, Pencil, Pin, PinOff, ShieldX, SmilePlus, Trash2 } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import ReasonDialog from "../admin/ReasonDialog";
import ReportModal, { type ReportTarget } from "./ReportModal";
import { Avatar, RoleBadge } from "./ChatIdentity";
import { MessageAttachments } from "./AttachmentView";
import { ChatApi } from "../../services/api/Chat.api";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { isModeratable, moderationErrorText, REASON_MAX, REASON_MIN } from "../../utils/chat-moderation";
import {
  CHAT_BODY_MAX,
  CHAT_PIN_MAX,
  CHAT_REACTIONS,
  CHAT_TITLE_MAX,
  type ChatAttachment,
  type ChatMessage,
  type ChatPermissions,
  type ChatRole,
} from "../../interfaces/Chat";
import {
  canDeleteMessage,
  canEditMessage,
  dateTimeLabel,
  displayName,
  hasReacted,
  isTeamRole,
  mentionTokens,
  richSegments,
  selectedFromMessage,
  timeLabel,
  toMentionTargets,
} from "../../utils/chat";

/** Texte d'un message : jamais interprété en HTML ; liens http(s) sûrs et mentions surlignées. */
export const MessageText = ({ text, mentions }: { text: string; mentions?: ChatMessage["mentions"] }) => {
  const segments = useMemo(() => richSegments(text, mentionTokens(mentions)), [text, mentions]);
  return (
    <p className="whitespace-pre-wrap break-words text-sm text-ink [overflow-wrap:anywhere]">
      {segments.map((segment, index) =>
        segment.type === "link" ? (
          <a
            key={index}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-600"
          >
            {segment.value}
          </a>
        ) : segment.type === "mention" ? (
          <span key={index} className="rounded bg-brand-100 px-1 font-medium text-brand-700">
            {segment.value}
          </span>
        ) : (
          <span key={index}>{segment.value}</span>
        ),
      )}
    </p>
  );
};

interface MessageItemProps {
  message: ChatMessage;
  userId: number | null;
  permissions: ChatPermissions;
  myRole: ChatRole | null;
  /** Salon en lecture seule : ni réaction ni épinglage, accusé de lecture toujours possible */
  readOnly: boolean;
  highlighted: boolean;
  onReply: (message: ChatMessage) => void;
  onJumpTo: (id: number) => void;
  onChange: (message: ChatMessage) => void;
  onShowAcks: (message: ChatMessage) => void;
  /** Aperçu sans actions (panneaux Épinglés, Annonces, Recherche) */
  compact?: boolean;
}

const MessageItem = ({
  message,
  userId,
  permissions,
  myRole,
  readOnly,
  highlighted,
  onReply,
  onJumpTo,
  onChange,
  onShowAcks,
  compact = false,
}: MessageItemProps) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Modération (7h) : retrait motivé et signalement, du message ou de l'un de ses fichiers
  const [removal, setRemoval] = useState<{ attachment: ChatAttachment | null } | null>(null);
  const [removalError, setRemovalError] = useState("");
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Instant de référence figé par rendu d'ouverture de l'édition (délai de modification)
  const [now, setNow] = useState(() => Date.now());

  const isAnnouncement = message.kind === "announcement";
  const attachments = message.attachments ?? [];
  const reacted = hasReacted(message, userId);

  const run = async (action: () => Promise<ChatMessage>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      onChange({ ...result, ackedByMe: result.ackedByMe ?? message.ackedByMe, mine: result.mine ?? message.mine });
      return true;
    } catch (cause) {
      setError(
        getApiErrorCode(cause) === "CHAT_PIN_LIMIT"
          ? `Limite atteinte : ${CHAT_PIN_MAX} messages épinglés au maximum. Désépinglez-en un d'abord.`
          : getApiErrorMessage(cause, fallback),
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (message.status === "deleted" || message.status === "removed") {
    return (
      <div id={`message-${message.id}`} className="px-1 py-1.5">
        <p className="rounded-xl border border-dashed border-line-strong px-3 py-2 text-sm italic text-ink-subtle">
          {message.status === "removed" ? "Message retiré par la modération" : "Message supprimé"}
        </p>
      </div>
    );
  }

  const startEdit = () => {
    setNow(Date.now());
    setDraft(message.body ?? "");
    setDraftTitle(message.title ?? "");
    setError("");
    setEditing(true);
  };
  const editable = !compact && canEditMessage(message, permissions, now);
  const deletable = !compact && canDeleteMessage(message, permissions);
  const canReact = !compact && permissions.write && !readOnly;
  const canPin = !compact && permissions.pin && !readOnly;
  const moderatable = !compact && isModeratable(message, myRole, permissions.moderate);
  const canReport = !compact && permissions.report && !message.mine && !!userId;
  const reportTarget: ReportTarget = {
    roomId: message.roomId,
    targetType: isAnnouncement ? "announcement" : "message",
    messageId: message.id,
  };

  const confirmRemoval = async (reason: string) => {
    if (!removal) return;
    setBusy(true);
    setRemovalError("");
    try {
      if (removal.attachment) {
        const target = removal.attachment;
        await ChatApi.moderationRemoveAttachment(target.id, reason);
        onChange({
          ...message,
          attachments: attachments.filter((a) => a.id !== target.id),
          attachmentCount: Math.max(0, message.attachmentCount - 1),
        });
      } else {
        const result = await ChatApi.moderationRemoveMessage(message.id, reason);
        onChange({ ...result, ackedByMe: result.ackedByMe ?? message.ackedByMe, mine: result.mine ?? message.mine });
      }
      setRemoval(null);
    } catch (cause) {
      setRemovalError(
        moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "Le retrait a échoué."),
      );
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    const mentions = toMentionTargets(draft, selectedFromMessage(message.mentions));
    const ok = await run(
      () =>
        ChatApi.edit(message.id, {
          body: draft.trim(),
          ...(isAnnouncement ? { title: draftTitle.trim() } : {}),
          mentions,
          version: message.version,
        }),
      "La modification a échoué.",
    );
    if (ok) setEditing(false);
  };

  const toggleReaction = (emoji: string) => run(() => ChatApi.react(message.id, emoji, !reacted(emoji)), "La réaction a échoué.");

  const reply = message.replyTo;
  const mine = !!message.mine;

  const wrapper = isAnnouncement
    ? "rounded-2xl border border-brand-200 bg-brand-50/50 p-3 sm:p-4 shadow-card"
    : mine
      ? "rounded-2xl bg-brand-50/70 p-3"
      : "rounded-2xl bg-surface border border-line p-3";

  return (
    <article
      id={`message-${message.id}`}
      aria-label={`Message de ${displayName(message.author)}, ${timeLabel(message.createdAt)}`}
      className={`${wrapper} transition-shadow duration-500 ${highlighted ? "ring-2 ring-brand-500" : ""}`}
    >
      <div className="flex items-start gap-3">
        <Avatar identity={message.author} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-ink">{displayName(message.author)}</span>
            <RoleBadge role={message.authorRole} />
            {isAnnouncement && (
              <Badge tone="warning">
                <Megaphone className="h-3 w-3" aria-hidden="true" />
                Annonce
              </Badge>
            )}
            {message.pinned && (
              <Badge tone="info">
                <Pin className="h-3 w-3" aria-hidden="true" />
                Épinglé
              </Badge>
            )}
            <time dateTime={message.createdAt} title={dateTimeLabel(message.createdAt)} className="text-xs text-ink-subtle">
              {timeLabel(message.createdAt)}
            </time>
            {message.editedAt && (
              <span className="text-xs text-ink-subtle" title={dateTimeLabel(message.editedAt)}>
                Modifié
              </span>
            )}
          </div>

          {reply &&
            (reply.available ? (
              <button
                type="button"
                onClick={() => onJumpTo(reply.id)}
                className="mt-1.5 flex w-full min-w-0 items-start gap-2 rounded-lg border-l-4 border-brand-600 bg-gray-50 px-2.5 py-1.5 text-left text-xs hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                aria-label={`Aller au message de ${displayName(reply.author)}`}
              >
                <CornerUpLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{displayName(reply.author)}</span>
                  <span className="block truncate text-ink-muted">{reply.excerpt}</span>
                </span>
              </button>
            ) : (
              <p className="mt-1.5 rounded-lg border-l-4 border-line-strong bg-gray-50 px-2.5 py-1.5 text-xs italic text-ink-subtle">
                Message indisponible
              </p>
            ))}

          {editing ? (
            <div className="mt-2 flex flex-col gap-2">
              {isAnnouncement && (
                <div>
                  <label htmlFor={`edit-title-${message.id}`} className="sr-only">
                    Titre de l'annonce
                  </label>
                  <input
                    id={`edit-title-${message.id}`}
                    value={draftTitle}
                    maxLength={CHAT_TITLE_MAX}
                    onChange={(event) => setDraftTitle(event.target.value)}
                    className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                  />
                </div>
              )}
              <label htmlFor={`edit-${message.id}`} className="sr-only">
                Modifier le message
              </label>
              <textarea
                id={`edit-${message.id}`}
                value={draft}
                rows={3}
                onChange={(event) => setDraft(event.target.value)}
                data-autofocus
                className="w-full resize-y rounded-xl border border-line-strong bg-surface p-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
              <p className={`text-xs ${draft.length > CHAT_BODY_MAX ? "font-medium text-red-700" : "text-ink-subtle"}`}>
                {draft.length} / {CHAT_BODY_MAX}
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={busy}>
                  Annuler
                </Button>
                <Button
                  size="sm"
                  loading={busy}
                  disabled={!draft.trim() || draft.length > CHAT_BODY_MAX || (isAnnouncement && !draftTitle.trim())}
                  onClick={saveEdit}
                >
                  Enregistrer
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-1 flex flex-col gap-1">
              {isAnnouncement && message.title && <h3 className="text-base font-semibold text-ink">{message.title}</h3>}
              {message.body && <MessageText text={message.body} mentions={message.mentions} />}
              {attachments.length > 0 && (
                <MessageAttachments
                  attachments={attachments}
                  userId={userId}
                  canDelete={!compact && permissions.write && !readOnly}
                  canRemove={(attachment) => !compact && isModeratable({ ...attachment, mine: attachment.uploaderId === userId, status: "active", authorRole: message.authorRole }, myRole, permissions.moderate)}
                  onRemove={(attachment) => {
                    setRemovalError("");
                    setRemoval({ attachment });
                  }}
                  onReport={
                    canReport
                      ? (attachment) => setReport({ roomId: message.roomId, targetType: "attachment", attachmentId: attachment.id, messageId: message.id })
                      : undefined
                  }
                  onDeleted={(removed) =>
                    onChange({
                      ...message,
                      attachments: attachments.filter((a) => a.id !== removed.id),
                      attachmentCount: Math.max(0, message.attachmentCount - 1),
                    })
                  }
                />
              )}
            </div>
          )}

          {message.reactions.some((r) => r.count > 0) && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Réactions">
              {message.reactions
                .filter((r) => r.count > 0)
                .map((r) => {
                  const active = reacted(r.emoji);
                  return (
                    <li key={r.emoji}>
                      <button
                        type="button"
                        disabled={!canReact || busy}
                        aria-pressed={active}
                        aria-label={`${r.emoji}, ${r.count} réaction${r.count > 1 ? "s" : ""}${active ? ", la vôtre" : ""}`}
                        onClick={() => toggleReaction(r.emoji)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-default ${
                          active ? "border-brand-600 bg-brand-100 text-brand-700" : "border-line-strong bg-surface text-ink-muted"
                        }`}
                      >
                        <span aria-hidden="true">{r.emoji}</span>
                        {r.count}
                      </button>
                    </li>
                  );
                })}
            </ul>
          )}

          {message.requiresAck && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {message.ackedByMe ? (
                <Badge tone="brand">
                  <CheckCheck className="h-3 w-3" aria-hidden="true" />
                  Lu
                </Badge>
              ) : (
                !mine && (
                  <Button
                    size="sm"
                    icon={<Check className="h-3.5 w-3.5" />}
                    loading={busy}
                    onClick={() => run(() => ChatApi.ack(message.id), "L'accusé de lecture a échoué.")}
                  >
                    J'ai lu
                  </Button>
                )
              )}
              {isTeamRole(myRole) && message.ackCount !== undefined && (
                <Button size="sm" variant="secondary" onClick={() => onShowAcks(message)}>
                  {message.ackCount} lecture{message.ackCount > 1 ? "s" : ""} · Suivi
                </Button>
              )}
            </div>
          )}

          {error && (
            <Alert className="mt-2" tone="error">
              {error}
            </Alert>
          )}

          {!compact && !editing && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {permissions.write && !readOnly && (
                <ActionButton label="Répondre" onClick={() => onReply(message)} icon={<CornerUpLeft className="h-4 w-4" />} />
              )}
              {canReact && (
                <ActionButton
                  label="Réagir"
                  expanded={pickerOpen}
                  onClick={() => setPickerOpen((open) => !open)}
                  icon={<SmilePlus className="h-4 w-4" />}
                />
              )}
              {canPin && (
                <ActionButton
                  label={message.pinned ? "Désépingler" : "Épingler"}
                  disabled={busy}
                  onClick={() =>
                    run(() => (message.pinned ? ChatApi.unpin(message.id) : ChatApi.pin(message.id)), "L'épinglage a échoué.")
                  }
                  icon={message.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                />
              )}
              {editable && <ActionButton label="Modifier" onClick={startEdit} icon={<Pencil className="h-4 w-4" />} />}
              {deletable && (
                <ActionButton label="Supprimer" onClick={() => setConfirmDelete(true)} icon={<Trash2 className="h-4 w-4" />} />
              )}
              {moderatable && (
                <ActionButton
                  label="Retirer"
                  onClick={() => {
                    setRemovalError("");
                    setRemoval({ attachment: null });
                  }}
                  icon={<ShieldX className="h-4 w-4" />}
                />
              )}
              {canReport && <ActionButton label="Signaler" onClick={() => setReport(reportTarget)} icon={<Flag className="h-4 w-4" />} />}
            </div>
          )}

          {pickerOpen && canReact && (
            <div role="group" aria-label="Choisir une réaction" className="mt-1 flex flex-wrap gap-1">
              {CHAT_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={busy}
                  aria-label={`Réagir avec ${emoji}${reacted(emoji) ? " (retirer)" : ""}`}
                  aria-pressed={reacted(emoji)}
                  onClick={async () => {
                    if (await toggleReaction(emoji)) setPickerOpen(false);
                  }}
                  className={`rounded-lg px-2 py-1 text-base hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                    reacted(emoji) ? "bg-brand-100" : ""
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {removal && (
        <ReasonDialog
          title={removal.attachment ? "Retirer ce fichier" : "Retirer ce message"}
          message={
            removal.attachment
              ? `« ${removal.attachment.name} » sera retiré de la conversation pour tous. Le motif est conservé et visible de son auteur.`
              : "Le message sera remplacé par « Message retiré par la modération » pour tous. Le motif est conservé et visible de son auteur."
          }
          confirmLabel="Retirer"
          tone="danger"
          reasonLabel={`Motif (obligatoire, ${REASON_MIN} à ${REASON_MAX} caractères, communiqué à l'auteur)`}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          loading={busy}
          error={removalError || null}
          onConfirm={(reason) => void confirmRemoval(reason)}
          onClose={() => setRemoval(null)}
        />
      )}
      {report && <ReportModal target={report} title={report.targetType === "attachment" ? "Signaler ce fichier" : "Signaler ce message"} onClose={() => setReport(null)} />}
      <ConfirmDialog
        isOpen={confirmDelete}
        title="Supprimer ce message ?"
        message="Il sera remplacé par « Message supprimé » pour tous les participants."
        confirmLabel="Supprimer"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          await run(() => ChatApi.remove(message.id), "La suppression a échoué.");
          setConfirmDelete(false);
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </article>
  );
};

const ActionButton = ({
  label,
  icon,
  onClick,
  disabled,
  expanded,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  expanded?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-label={label}
    aria-expanded={expanded}
    title={label}
    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60"
  >
    {icon}
    <span className="hidden sm:inline">{label}</span>
  </button>
);

export default memo(MessageItem);
