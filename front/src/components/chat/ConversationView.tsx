import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  BellOff,
  BellRing,
  CheckCheck,
  Megaphone,
  Paperclip,
  Flag,
  Pin,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  WifiOff,
} from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import LoadingState from "../ui/LoadingState";
import Composer from "./Composer";
import MessageItem from "./MessageItem";
import { RoleBadge } from "./ChatIdentity";
import { FilesPanel } from "./ChatFilesPanel";
import { ModerationLogPanel, ReportsPanel } from "./ModerationPanels";
import { AcksModal, AnnouncementForm, AnnouncementsPanel, ParticipantsPanel, PinsPanel, SearchPanel } from "./ConversationPanels";
import { useConversation, type ScrollIntent } from "../../services/chat/use-conversation";
import { chatSocket, type ConnectionStatus } from "../../services/chat/chat-socket";
import { useMuteRoom, useOpenReportCount } from "../../services/hooks/use-chat.service";
import { ChatApi } from "../../services/api/Chat.api";
import { getApiErrorMessage } from "../../services/utils/api-error";
import type { ChatMessage, ChatRoomDetail } from "../../interfaces/Chat";
import {
  dateTimeLabel,
  dayKey,
  dayLabel,
  missedMessagesLabel,
  ROOM_STATE_LABELS,
  timeLabel,
  typingLabel,
} from "../../utils/chat";

type Panel = "participants" | "pins" | "announcements" | "search" | "files" | "announce" | "moderation" | "reports" | null;

function useSocketStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>(chatSocket.status);
  useEffect(() => {
    const off = chatSocket.on<ConnectionStatus>("status", setStatus);
    return () => {
      off();
    };
  }, []);
  return status;
}

function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

interface ConversationViewProps {
  room: ChatRoomDetail;
  userId: number | null;
  focusId: number | null;
  /** Mobile : retour à la liste */
  backTo: string;
  onAccessLost: () => void;
}

/** Conversation d'un salon : en-tête, fil de messages, composeur et panneaux. */
const ConversationView = ({ room, userId, focusId, backTo, onAccessLost }: ConversationViewProps) => {
  const queryClient = useQueryClient();
  const convo = useConversation({ roomId: room.id, focusId, userId, onAccessLost });
  const { state, pending } = convo;
  const mute = useMuteRoom(room.id);
  const status = useSocketStatus();
  const tabVisible = useTabVisible();

  // Lien de notification « signalement reçu » : ?panneau=signalements (équipe habilitée seulement)
  const [searchParams, setSearchParams] = useSearchParams();
  const [panel, setPanelState] = useState<Panel>(() =>
    searchParams.get("panneau") === "signalements" && room.permissions.moderate ? "reports" : null,
  );
  const setPanel = (next: Panel) => {
    setPanelState(next);
    if (next === null && searchParams.has("panneau")) {
      const params = new URLSearchParams(searchParams);
      params.delete("panneau");
      setSearchParams(params, { replace: true });
    }
  };
  const openReports = useOpenReportCount(room.id, room.permissions.moderate);
  const [acksFor, setAcksFor] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [actionError, setActionError] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const [endVisible, setEndVisible] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prependRef = useRef({ height: 0, top: 0 });
  const markedRef = useRef(state.lastReadAtOpen);

  const items = state.items;
  const lastId = items.length > 0 ? items[items.length - 1].id : 0;
  const { permissions } = room;
  const readOnly = room.state === "read_only";

  // ── Défilement ──
  const run = useCallback((intent: ScrollIntent) => {
    const el = listRef.current;
    if (!el) return;
    const place = (selector: string, center: boolean) => {
      const target = el.querySelector<HTMLElement>(selector);
      if (!target) return false;
      const offset = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      el.scrollTop = center ? offset - el.clientHeight / 2 + target.clientHeight / 2 : offset - 16;
      return true;
    };
    switch (intent.type) {
      case "bottom":
        el.scrollTop = el.scrollHeight;
        break;
      case "separator":
        if (!place("#chat-new-separator", false)) el.scrollTop = el.scrollHeight;
        break;
      case "message":
        if (!place(`#message-${intent.id}`, true)) el.scrollTop = el.scrollHeight;
        break;
      case "preserve":
        el.scrollTop = prependRef.current.top + (el.scrollHeight - prependRef.current.height);
        break;
    }
  }, []);

  useLayoutEffect(() => {
    if (state.intent) run(state.intent);
  }, [state.intent, run]);

  // Nouveau message : on reste collé en bas seulement si l'on y était
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && atBottomRef.current && !state.hasMoreAfter) el.scrollTop = el.scrollHeight;
  }, [lastId, pending.length, state.hasMoreAfter]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    atBottomRef.current = bottom;
    setAtBottom((current) => (current === bottom ? current : bottom));
    if (el.scrollTop < 120 && state.hasMoreBefore && !state.loadingOlder) olderWithAnchor();
  };

  const olderWithAnchor = () => {
    const el = listRef.current;
    if (el) prependRef.current = { height: el.scrollHeight, top: el.scrollTop };
    void convo.loadOlder();
  };

  // ── Lecture effective : onglet visible ET fin de conversation réellement affichée ──
  useEffect(() => {
    const el = listRef.current;
    const end = endRef.current;
    if (!el || !end || state.phase !== "ready") return;
    const observer = new IntersectionObserver((entries) => setEndVisible(entries.some((e) => e.isIntersecting)), {
      root: el,
      threshold: 0,
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, [state.phase]);

  useEffect(() => {
    if (!permissions.read || !endVisible || !tabVisible || state.hasMoreAfter || lastId <= markedRef.current) return;
    const timer = setTimeout(() => {
      ChatApi.markRead(room.id, lastId)
        .then(() => {
          markedRef.current = Math.max(markedRef.current, lastId);
          void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
          void queryClient.invalidateQueries({ queryKey: ["chat", "rooms"] });
        })
        .catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [permissions.read, endVisible, tabVisible, state.hasMoreAfter, lastId, room.id, queryClient]);

  const markAllRead = async () => {
    setActionError("");
    try {
      await ChatApi.markAllRead(room.id);
      markedRef.current = Math.max(markedRef.current, lastId);
      void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
      void queryClient.invalidateQueries({ queryKey: ["chat", "rooms"] });
    } catch (error) {
      setActionError(getApiErrorMessage(error, "Impossible de tout marquer comme lu."));
    }
  };

  const toggleMute = () => {
    setActionError("");
    mute.mutate(!room.muted, {
      onError: (error) => setActionError(getApiErrorMessage(error, "Impossible de modifier le mode silencieux.")),
    });
  };

  const onMessageChange = useCallback(
    (message: ChatMessage) => {
      convo.apply([message]);
      void queryClient.invalidateQueries({ queryKey: ["chat", "pins"] });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [convo.apply, queryClient],
  );

  const typing = useMemo(() => typingLabel(convo.typingNames), [convo.typingNames]);

  const writeBlocked = !permissions.write && !readOnly;
  const panelProps = {
    roomId: room.id,
    userId,
    permissions,
    myRole: room.role,
    readOnly,
    onClose: () => setPanel(null),
    onJumpTo: convo.jumpTo,
    onChange: onMessageChange,
    onShowAcks: setAcksFor,
  };

  return (
    <section aria-label={`Conversation : ${room.event.name ?? "Événement"}`} className="flex h-full min-h-0 flex-col bg-canvas">
      {/* En-tête */}
      <header className="border-b border-line bg-surface px-3 py-3 sm:px-4">
        <div className="flex items-start gap-2">
          <Link
            to={backTo}
            aria-label="Retour à la liste des conversations"
            className="-ml-1 inline-flex rounded-lg p-2 text-ink-muted hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 lg:hidden"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold text-ink sm:text-lg">{room.event.name ?? "Événement"}</h1>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
              {room.organization && <span className="truncate">{room.organization.name}</span>}
              <RoleBadge role={room.role} />
              {room.state !== "open" && <Badge tone={room.state === "team_only" ? "warning" : "neutral"}>{ROOM_STATE_LABELS[room.state]}</Badge>}
              <Link
                to={`/event/${room.eventId}`}
                className="font-medium text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                Voir l'événement
              </Link>
            </p>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {permissions.viewParticipants && (
            <Button size="sm" variant="secondary" icon={<Users className="h-3.5 w-3.5" />} onClick={() => setPanel("participants")}>
              Participants
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={<Pin className="h-3.5 w-3.5" />} onClick={() => setPanel("pins")}>
            Épinglés{room.pinnedCount > 0 ? ` (${room.pinnedCount})` : ""}
          </Button>
          <Button size="sm" variant="secondary" icon={<Megaphone className="h-3.5 w-3.5" />} onClick={() => setPanel("announcements")}>
            Annonces
          </Button>
          <Button size="sm" variant="secondary" icon={<Paperclip className="h-3.5 w-3.5" />} onClick={() => setPanel("files")}>
            Fichiers
          </Button>
          <Button size="sm" variant="secondary" icon={<Search className="h-3.5 w-3.5" />} onClick={() => setPanel("search")}>
            Rechercher
          </Button>
          {permissions.moderate && (
            <>
              <Button size="sm" variant="secondary" icon={<ShieldCheck className="h-3.5 w-3.5" />} onClick={() => setPanel("moderation")}>
                Modération
              </Button>
              <Button size="sm" variant="secondary" icon={<Flag className="h-3.5 w-3.5" />} onClick={() => setPanel("reports")}>
                Signalements{openReports.data ? ` (${openReports.data})` : ""}
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={room.muted ? <BellRing className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            onClick={toggleMute}
            loading={mute.isPending}
            aria-pressed={room.muted}
            aria-describedby="chat-mute-help"
          >
            {room.muted ? "Réactiver les notifications" : "Mode silencieux"}
          </Button>
          <Button size="sm" variant="ghost" icon={<CheckCheck className="h-3.5 w-3.5" />} onClick={markAllRead} disabled={room.unread === 0}>
            Tout marquer comme lu
          </Button>
        </div>
        <p id="chat-mute-help" className="mt-1.5 text-xs text-ink-subtle">
          {room.muted
            ? "Conversation en silencieux : les messages ordinaires ne vous notifient plus. Les mentions, annonces et épinglages vous notifient toujours."
            : "Le mode silencieux coupe les notifications des messages ordinaires ; les mentions, annonces et épinglages restent notifiés."}
        </p>
      </header>

      {status === "offline" && (
        <div role="status" className="flex items-center gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          Connexion perdue — reconnexion… Vous pouvez toujours envoyer des messages.
        </div>
      )}
      {room.state === "team_only" && (
        <div role="status" className="bg-amber-50 px-4 py-2 text-sm text-amber-800">
          Visible par l'équipe seulement jusqu'à la publication.
        </div>
      )}
      {!room.organizationActive && (
        <div role="status" className="bg-gray-100 px-4 py-2 text-sm text-ink-muted">
          L'association est actuellement inactive : la conversation n'est pas ouverte à l'écriture.
        </div>
      )}
      {actionError && (
        <div className="px-3 pt-2">
          <Alert>{actionError}</Alert>
        </div>
      )}

      {/* Fil de messages */}
      <div className="relative min-h-0 flex-1">
        {state.phase === "loading" ? (
          <LoadingState label="Chargement des messages…" />
        ) : state.phase === "error" ? (
          <div className="p-4">
            <Alert>
              <span>{state.error} </span>
              <button type="button" onClick={convo.reload} className="inline-flex items-center gap-1 font-medium underline">
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Réessayer
              </button>
            </Alert>
          </div>
        ) : (
          <div
            ref={listRef}
            onScroll={onScroll}
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label="Messages de la conversation"
            tabIndex={0}
            className="h-full overflow-y-auto overflow-x-hidden px-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:px-4"
          >
            {state.hasMoreBefore && (
              <div className="mb-3 flex justify-center">
                <Button size="sm" variant="secondary" loading={state.loadingOlder} onClick={olderWithAnchor}>
                  Messages plus anciens
                </Button>
              </div>
            )}

            {items.length === 0 && pending.length === 0 && (
              <p className="py-12 text-center text-sm text-ink-muted">Aucun message pour l'instant</p>
            )}

            <ul className="flex flex-col gap-2">
              {items.map((message, index) => {
                const previous = items[index - 1];
                const newDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
                return (
                  <li key={message.id} className="flex flex-col gap-2">
                    {newDay && (
                      <p className="my-1 text-center text-xs font-medium capitalize text-ink-subtle">{dayLabel(message.createdAt)}</p>
                    )}
                    {state.separatorId === message.id && (
                      <div id="chat-new-separator" className="flex items-center gap-2 text-xs font-semibold text-brand-700" role="separator">
                        <span className="h-px flex-1 bg-brand-200" />
                        Nouveaux messages
                        <span className="h-px flex-1 bg-brand-200" />
                      </div>
                    )}
                    <MessageItem
                      message={message}
                      userId={userId}
                      permissions={permissions}
                      myRole={room.role}
                      readOnly={readOnly}
                      highlighted={convo.highlightId === message.id}
                      onReply={setReplyTo}
                      onJumpTo={convo.jumpTo}
                      onChange={onMessageChange}
                      onShowAcks={setAcksFor}
                    />
                  </li>
                );
              })}
            </ul>

            {state.hasMoreAfter && (
              <div className="mt-3 flex justify-center">
                <Button size="sm" variant="secondary" loading={state.loadingNewer} onClick={() => void convo.loadNewer()}>
                  Messages plus récents
                </Button>
              </div>
            )}

            {pending.length > 0 && (
              <ul className="mt-2 flex flex-col gap-2" aria-label="Messages en attente d'envoi">
                {pending.map((item) => (
                  <li key={item.clientId} className="rounded-2xl border border-dashed border-line-strong bg-surface p-3">
                    {item.body && (
                      <p className="whitespace-pre-wrap break-words text-sm text-ink [overflow-wrap:anywhere]">{item.body}</p>
                    )}
                    {(item.attachmentIds?.length ?? 0) > 0 && (
                      <p className="text-xs text-ink-subtle">
                        {item.attachmentIds?.length} pièce{(item.attachmentIds?.length ?? 0) > 1 ? "s jointes" : " jointe"}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      {item.status === "sending" ? (
                        <span className="text-ink-subtle" role="status">
                          Envoi en cours… · {timeLabel(item.createdAt)}
                        </span>
                      ) : (
                        <>
                          <Badge tone="warning">En attente</Badge>
                          <span className="text-red-700" role="alert">
                            {item.error}
                          </span>
                          <Button size="sm" onClick={() => convo.retry(item.clientId)} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                            Réessayer
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => convo.discard(item.clientId)}>
                            Abandonner
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-2 min-h-5 text-xs italic text-ink-subtle" aria-live="polite">
              {typing}
            </p>
            <div ref={endRef} className="h-px" aria-hidden="true" />
          </div>
        )}

        {convo.missedCount > 0 && (
          <p role="status" className="sr-only">
            {missedMessagesLabel(convo.missedCount)}
          </p>
        )}
        {state.phase === "ready" && (!atBottom || state.hasMoreAfter) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              size="sm"
              className="pointer-events-auto max-w-[calc(100%-1.5rem)] whitespace-normal text-center shadow-card-hover"
              icon={<ArrowDown className="h-3.5 w-3.5" />}
              onClick={convo.jumpToLatest}
            >
              {convo.missedCount > 0 ? `${missedMessagesLabel(convo.missedCount)} — revenir aux derniers messages` : "Revenir aux derniers messages"}
            </Button>
          </div>
        )}
      </div>

      {/* Composeur ou état */}
      {readOnly ? (
        <div className="border-t border-line bg-surface p-4 text-sm text-ink-muted" role="status">
          {room.readOnlyAt
            ? `Conversation en lecture seule depuis le ${dateTimeLabel(room.readOnlyAt)}`
            : "Conversation en lecture seule"}
          {room.expiresAt ? `. Suppression le ${dateTimeLabel(room.expiresAt)}.` : "."}
        </div>
      ) : writeBlocked ? (
        <div className="border-t border-line bg-surface p-4 text-sm text-ink-muted" role="status">
          Vous ne pouvez pas écrire dans cette conversation.
        </div>
      ) : (
        <Composer
          roomId={room.id}
          userId={userId}
          permissions={permissions}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={convo.send}
          onOpenAnnouncement={() => setPanel("announce")}
        />
      )}

      {panel === "participants" && (
        <ParticipantsPanel
          roomId={room.id}
          eventId={room.eventId}
          userId={userId}
          myRole={room.role}
          permissions={permissions}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "moderation" && permissions.moderate && <ModerationLogPanel roomId={room.id} onClose={() => setPanel(null)} />}
      {panel === "reports" && permissions.moderate && (
        <ReportsPanel roomId={room.id} onClose={() => setPanel(null)} onJumpTo={convo.jumpTo} />
      )}
      {panel === "pins" && <PinsPanel {...panelProps} />}
      {panel === "announcements" && <AnnouncementsPanel {...panelProps} />}
      {panel === "files" && (
        <FilesPanel
          roomId={room.id}
          userId={userId}
          canDelete={permissions.write && !readOnly}
          onClose={() => setPanel(null)}
          onJumpTo={convo.jumpTo}
        />
      )}
      {panel === "search" && <SearchPanel roomId={room.id} onClose={() => setPanel(null)} onJumpTo={convo.jumpTo} />}
      {panel === "announce" && (
        <AnnouncementForm roomId={room.id} onClose={() => setPanel(null)} onSent={(message) => convo.apply([message])} />
      )}
      {acksFor && <AcksModal message={acksFor} onClose={() => setAcksFor(null)} />}
    </section>
  );
};

export default ConversationView;
