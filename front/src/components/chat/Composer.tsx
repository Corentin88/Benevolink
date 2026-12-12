import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AtSign, Megaphone, Send, Smile, X } from "lucide-react";
import { AttachmentButton, AttachmentTray } from "./AttachmentUploader";
import { useAttachmentUploads } from "../../services/chat/use-attachment-uploads";
import { formatSize } from "../../utils/chat-files";
import Button from "../ui/Button";
import { useParticipants, useUploadRules } from "../../services/hooks/use-chat.service";
import { chatSocket } from "../../services/chat/chat-socket";
import { CHAT_BODY_MAX, type ChatMessage, type ChatPermissions, type MentionTargets } from "../../interfaces/Chat";
import {
  activeMentionQuery,
  displayName,
  EMOJI_CHOICES,
  filterByQuery,
  insertMention,
  MENTION_ALL_LABEL,
  mentionLabelOfTask,
  mentionLabelOfUser,
  toMentionTargets,
  type SelectedMention,
} from "../../utils/chat";

const TYPING_THROTTLE_MS = 3_000;

interface Suggestion {
  key: string;
  mention: SelectedMention;
  title: string;
  hint: string;
}

interface ComposerProps {
  roomId: number;
  userId: number | null;
  permissions: ChatPermissions;
  replyTo: ChatMessage | null;
  onCancelReply: () => void;
  onSend: (input: { body: string; replyToId?: number; mentions: MentionTargets; attachmentIds?: number[] }) => void;
  onOpenAnnouncement?: () => void;
}

/** Zone de saisie : compteur, émojis, mentions par identifiants, réponse citée, indicateur de saisie. */
const Composer = ({ roomId, userId, permissions, replyTo, onCancelReply, onSend, onOpenAnnouncement }: ComposerProps) => {
  const [text, setText] = useState("");
  const [selected, setSelected] = useState<SelectedMention[]>([]);
  const [caret, setCaret] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [mentionsWanted, setMentionsWanted] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [pickErrors, setPickErrors] = useState<string[]>([]);
  const lastTyping = useRef(0);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();
  const listId = useId();
  const emojiId = useId();

  const { quota } = useUploadRules(roomId);
  const uploads = useAttachmentUploads(roomId, quota);
  const participants = useParticipants(roomId, undefined, mentionsWanted);
  const query = activeMentionQuery(text, caret);
  const queryOpen = query !== null && query.start !== dismissedAt;

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!query || !participants.data) return [];
    const users: Suggestion[] = participants.data.participants
      .filter((p) => p.userId !== userId)
      .map((p) => ({
        key: `u${p.userId}`,
        mention: { kind: "user", id: p.userId, label: mentionLabelOfUser(p) },
        title: displayName(p),
        hint: "Participant",
      }));
    const groups: Suggestion[] = permissions.mentionGroups
      ? [
          { key: "all", mention: { kind: "all", id: 0, label: MENTION_ALL_LABEL }, title: "Tous", hint: "Toute la conversation" },
          ...participants.data.tasks.map((t): Suggestion => ({
            key: `t${t.taskId}`,
            mention: { kind: "task", id: t.taskId, label: mentionLabelOfTask(t.name) },
            title: t.name,
            hint: `Mission · ${t.activeCount} bénévole${t.activeCount > 1 ? "s" : ""}`,
          })),
        ]
      : [];
    return filterByQuery([...groups, ...users], query.query, (s) => s.title, 8);
  }, [query, participants.data, permissions.mentionGroups, userId]);

  const showSuggestions = queryOpen && mentionsWanted;
  const activeOptionId = showSuggestions && !participants.isLoading && suggestions.length > 0
    ? `${listId}-${Math.min(activeIndex, suggestions.length - 1)}`
    : undefined;
  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView({ block: "nearest" });
  }, [activeOptionId]);
  const tooLong = text.length > CHAT_BODY_MAX;
  const hasContent = text.trim().length > 0 || uploads.attachmentIds.length > 0;
  const canSend = hasContent && !tooLong && uploads.ready;

  const onChange = (value: string, position: number) => {
    setText(value);
    setCaret(position);
    setActiveIndex(0);
    setDismissedAt(null);
    if (activeMentionQuery(value, position)) setMentionsWanted(true);
    const now = Date.now();
    if (value.trim() && now - lastTyping.current >= TYPING_THROTTLE_MS) {
      lastTyping.current = now;
      chatSocket.typing(roomId);
    }
  };

  const pick = (suggestion: Suggestion) => {
    if (!query) return;
    const next = insertMention(text, caret, query.start, suggestion.mention.label);
    setText(next.text);
    setCaret(next.caret);
    setSelected((current) => [
      ...current.filter((m) => !(m.kind === suggestion.mention.kind && m.id === suggestion.mention.id)),
      suggestion.mention,
    ]);
    requestAnimationFrame(() => {
      areaRef.current?.focus();
      areaRef.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const insertText = (value: string) => {
    const area = areaRef.current;
    const start = area?.selectionStart ?? text.length;
    const end = area?.selectionEnd ?? text.length;
    const next = `${text.slice(0, start)}${value}${text.slice(end)}`;
    setText(next);
    const position = start + value.length;
    setCaret(position);
    requestAnimationFrame(() => {
      areaRef.current?.focus();
      areaRef.current?.setSelectionRange(position, position);
    });
  };

  const submit = () => {
    if (!canSend) return;
    onSend({
      body: text.trim(),
      replyToId: replyTo?.id,
      mentions: toMentionTargets(text, selected),
      attachmentIds: uploads.attachmentIds.length > 0 ? uploads.attachmentIds : undefined,
    });
    uploads.clear();
    setPickErrors([]);
    setText("");
    setSelected([]);
    setCaret(0);
    setEmojiOpen(false);
    onCancelReply();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement | HTMLUListElement>) => {
    if (showSuggestions && suggestions.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex((index) => (index + delta + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(suggestions[Math.min(activeIndex, suggestions.length - 1)]);
        return;
      }
    }
    if (event.key === "Escape" && showSuggestions && query) {
      event.preventDefault();
      setDismissedAt(query.start);
      areaRef.current?.focus();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="border-t border-line bg-surface p-3 sm:p-4">
      {replyTo && (
        <div className="mb-2 flex items-start gap-2 rounded-xl border-l-4 border-brand-600 bg-brand-50/60 px-3 py-2 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-ink">Réponse à {displayName(replyTo.author)}</p>
            <p className="truncate text-ink-muted">
              {replyTo.status === "active" ? (replyTo.body ?? replyTo.title ?? "") : "Message indisponible"}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Annuler la réponse"
            className="rounded-lg p-1 text-ink-subtle hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <AttachmentTray uploads={uploads} quota={quota} errors={pickErrors} onDismissErrors={() => setPickErrors([])} />

      <div className="relative">
        {showSuggestions && (
          <div className="absolute inset-x-0 bottom-full z-20 mb-2 rounded-xl border border-line bg-surface shadow-card-hover">
            {participants.isLoading ? (
              <p className="p-3 text-sm text-ink-muted" role="status">
                Chargement des participants…
              </p>
            ) : suggestions.length === 0 ? (
              <p className="p-3 text-sm text-ink-muted">Aucun participant correspondant.</p>
            ) : (
              <ul id={listId} role="listbox" tabIndex={0} aria-label="Mentionner" onKeyDown={onKeyDown} className="max-h-56 overflow-y-auto rounded-xl p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
                {suggestions.map((suggestion, index) => (
                  <li
                    key={suggestion.key}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      pick(suggestion);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${
                      index === activeIndex ? "bg-brand-50 text-ink" : "text-ink-muted hover:bg-gray-50"
                    }`}
                  >
                    <span className="truncate font-medium text-ink">@{suggestion.title}</span>
                    <span className="shrink-0 text-xs text-ink-subtle">{suggestion.hint}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {emojiOpen && (
          <div
            id={emojiId}
            role="group"
            aria-label="Choisir un émoji"
            className="absolute bottom-full left-0 z-20 mb-2 grid w-72 max-w-full grid-cols-9 gap-1 rounded-xl border border-line bg-surface p-2 shadow-card-hover"
          >
            {EMOJI_CHOICES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => insertText(emoji)}
                aria-label={`Insérer ${emoji}`}
                className="rounded-lg p-1 text-lg hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <label htmlFor={`${counterId}-area`} className="sr-only">
          Votre message
        </label>
        <textarea
          id={`${counterId}-area`}
          ref={areaRef}
          value={text}
          rows={2}
          placeholder="Écrire un message… (@ pour mentionner)"
          aria-describedby={counterId}
          aria-controls={activeOptionId ? listId : undefined}
          aria-activedescendant={activeOptionId}
          onChange={(event) => onChange(event.target.value, event.target.selectionStart)}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          className="max-h-40 min-h-16 w-full resize-y rounded-xl border border-line-strong bg-surface p-3 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setEmojiOpen((open) => !open)}
          aria-expanded={emojiOpen}
          aria-controls={emojiOpen ? emojiId : undefined}
          aria-label="Émojis"
          className="rounded-lg p-2 text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <Smile className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            insertText(text.length === 0 || /\s$/.test(text) ? "@" : " @");
            setMentionsWanted(true);
          }}
          aria-label="Mentionner quelqu'un"
          className="rounded-lg p-2 text-ink-muted hover:bg-gray-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <AtSign className="h-5 w-5" aria-hidden="true" />
        </button>
        <AttachmentButton uploads={uploads} quota={quota} onErrors={setPickErrors} />
        {permissions.announce && onOpenAnnouncement && (
          <Button variant="secondary" size="sm" icon={<Megaphone className="h-3.5 w-3.5" />} onClick={onOpenAnnouncement}>
            Annonce
          </Button>
        )}
        <p id={counterId} className={`ml-auto text-xs ${tooLong ? "font-medium text-red-700" : "text-ink-subtle"}`}>
          {text.length} / {CHAT_BODY_MAX}
          <span className="sr-only"> caractères</span>
        </p>
        <Button onClick={submit} disabled={!canSend} icon={<Send className="h-4 w-4" />}>
          Envoyer
        </Button>
      </div>
      <p className="mt-1 text-xs text-ink-subtle">
        Entrée pour envoyer, Maj + Entrée pour un retour à la ligne.
        {quota?.canUpload &&
          ` Fichiers : ${quota.filesPerMessage} par message, ${formatSize(quota.fileMax)} maximum chacun (${formatSize(quota.usedDay)} utilisés sur ${formatSize(quota.perDay)} aujourd'hui, ${formatSize(quota.usedEvent)} sur ${formatSize(quota.perEvent)} pour cet événement).`}
      </p>
      {uploads.hasFiles && !uploads.ready && (
        <p className="mt-1 text-xs text-amber-800" role="status">
          {uploads.busy
            ? "Envoi possible dès que tous les fichiers sont téléversés."
            : "Retirez les fichiers refusés ou en échec pour envoyer le message."}
        </p>
      )}
    </div>
  );
};

export default Composer;
