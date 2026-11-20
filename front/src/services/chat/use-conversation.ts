import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChatApi } from "../api/Chat.api";
import { chatSocket } from "./chat-socket";
import { getApiErrorCode, getApiErrorMessage, getApiErrorStatus } from "../utils/api-error";
import type { ChatMessage, ChatRoomDetail, MentionTargets } from "../../interfaces/Chat";
import {
  dropConfirmed,
  hasMentions,
  mergeMessages,
  missedMessageCount,
  normalizeIncoming,
  registerMissedMessages,
  unreadSeparatorId,
  type PendingMessage,
} from "../../utils/chat";

const PAGE = 40;

export type ScrollIntent =
  | { type: "bottom"; nonce: number }
  | { type: "separator"; nonce: number }
  | { type: "message"; id: number; nonce: number }
  | { type: "preserve"; nonce: number };

interface ConversationState {
  phase: "loading" | "ready" | "error";
  error: string;
  items: ChatMessage[];
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  /** Calculé UNE fois à l'arrivée : ne bouge pas quand de nouveaux messages arrivent */
  separatorId: number | null;
  lastReadAtOpen: number;
  loadingOlder: boolean;
  loadingNewer: boolean;
  /** Messages reçus pendant la lecture d'un ancien segment (non insérés : le défilement ne bouge pas) */
  missed: number[];
  intent: ScrollIntent | null;
}

const INITIAL: ConversationState = {
  phase: "loading",
  error: "",
  items: [],
  hasMoreBefore: false,
  hasMoreAfter: false,
  separatorId: null,
  lastReadAtOpen: 0,
  loadingOlder: false,
  loadingNewer: false,
  missed: [],
  intent: null,
};

let nonceCounter = 0;
const nonce = () => ++nonceCounter;

/** UUID v4 ; repli sans `randomUUID` (contexte non sécurisé). */
export function newClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function sendErrorMessage(error: unknown): string {
  if (getApiErrorCode(error) === "CHAT_RATE_LIMITED" || getApiErrorStatus(error) === 429)
    return "Vous envoyez trop de messages. Patientez quelques instants puis réessayez.";
  if (getApiErrorStatus(error) === undefined)
    return "Message non envoyé : connexion indisponible. Il sera renvoyé sans doublon.";
  return getApiErrorMessage(error, "Le message n'a pas pu être envoyé.");
}

interface Options {
  roomId: number;
  /** Accès direct à un message (`?message=`) */
  focusId: number | null;
  userId: number | null;
  /** Accès perdu (salon révoqué, expiré) */
  onAccessLost: () => void;
}

/**
 * Fenêtre de messages d'un salon : chargement initial (derniers messages ou autour d'un message),
 * historique progressif, temps réel, resynchronisation après reconnexion, envoi optimiste avec
 * `clientId` stable. Les écritures passent toujours par REST ; le socket ne fait que diffuser.
 */
export function useConversation({ roomId, focusId, userId, onAccessLost }: Options) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<ConversationState>(INITIAL);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [typing, setTyping] = useState<Record<number, { name: string; until: number }>>({});
  const [attempt, setAttempt] = useState(0);

  const stateRef = useRef(state);
  const onLostRef = useRef(onAccessLost);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    stateRef.current = state;
    onLostRef.current = onAccessLost;
  });

  const flash = useCallback((id: number) => {
    setHighlightId(id);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 2600);
  }, []);
  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );

  // ── Fusion commune (REST et temps réel) ──
  const apply = useCallback(
    (messages: ChatMessage[]) => {
      const incoming = messages.filter((m) => m.roomId === roomId).map((m) => normalizeIncoming(m, userId));
      if (incoming.length === 0) return;
      setState((s) => {
        const known = new Set(s.items.map((m) => m.id));
        // Hors fenêtre finale (lecture d'anciens messages) : un nouveau message ne s'insère pas, il sera chargé par la suite
        const accepted = incoming.filter((m) => known.has(m.id) || !s.hasMoreAfter);
        const missed = registerMissedMessages(s.missed, incoming, known, s.hasMoreAfter);
        if (accepted.length === 0) return missed === s.missed ? s : { ...s, missed };
        return { ...s, missed, items: mergeMessages(s.items, accepted) };
      });
      setPending((p) => dropConfirmed(p, incoming));
      setTyping((current) => {
        const authors = incoming.map((m) => m.authorId).filter((id): id is number => id !== null && id in current);
        if (authors.length === 0) return current;
        const next = { ...current };
        authors.forEach((id) => delete next[id]);
        return next;
      });
    },
    [roomId, userId],
  );

  // ── Chargement initial ──
  useEffect(() => {
    let cancelled = false;
    ChatApi.messages(roomId, focusId ? { around: focusId, limit: PAGE } : { limit: PAGE })
      .then((page) => {
        if (cancelled) return;
        const items = mergeMessages([], page.items.map((m) => normalizeIncoming(m, userId)));
        const separatorId = unreadSeparatorId(items, page.lastReadMessageId);
        const target = focusId && items.some((m) => m.id === focusId) ? focusId : null;
        setState({
          ...INITIAL,
          phase: "ready",
          items,
          hasMoreBefore: page.hasMoreBefore,
          hasMoreAfter: page.hasMoreAfter,
          separatorId,
          lastReadAtOpen: page.lastReadMessageId,
          intent: target
            ? { type: "message", id: target, nonce: nonce() }
            : separatorId !== null
              ? { type: "separator", nonce: nonce() }
              : { type: "bottom", nonce: nonce() },
        });
        if (target) flash(target);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const status = getApiErrorStatus(error);
        if (status === 403 || status === 404) {
          onLostRef.current();
          return;
        }
        setState({ ...INITIAL, phase: "error", error: getApiErrorMessage(error, "Impossible de charger les messages.") });
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, focusId, userId, attempt, flash]);

  const reload = useCallback(() => {
    setState(INITIAL);
    setAttempt((value) => value + 1);
  }, []);

  // ── Historique ──
  const loadOlder = useCallback(async () => {
    const s = stateRef.current;
    if (s.loadingOlder || !s.hasMoreBefore || s.items.length === 0) return;
    setState((v) => ({ ...v, loadingOlder: true }));
    try {
      const page = await ChatApi.messages(roomId, { before: s.items[0].id, limit: PAGE });
      setState((v) => ({
        ...v,
        loadingOlder: false,
        hasMoreBefore: page.hasMoreBefore,
        items: mergeMessages(v.items, page.items.map((m) => normalizeIncoming(m, userId))),
        intent: { type: "preserve", nonce: nonce() },
      }));
    } catch {
      setState((v) => ({ ...v, loadingOlder: false }));
    }
  }, [roomId, userId]);

  const loadNewer = useCallback(async () => {
    const s = stateRef.current;
    if (s.loadingNewer || !s.hasMoreAfter || s.items.length === 0) return;
    setState((v) => ({ ...v, loadingNewer: true }));
    try {
      const page = await ChatApi.messages(roomId, { after: s.items[s.items.length - 1].id, limit: PAGE });
      setState((v) => ({
        ...v,
        loadingNewer: false,
        hasMoreAfter: page.hasMoreAfter,
        items: mergeMessages(v.items, page.items.map((m) => normalizeIncoming(m, userId))),
      }));
    } catch {
      setState((v) => ({ ...v, loadingNewer: false }));
    }
  }, [roomId, userId]);

  const replaceWindow = useCallback(
    async (params: { around?: number }, intent: (items: ChatMessage[]) => ScrollIntent) => {
      try {
        const page = await ChatApi.messages(roomId, { ...params, limit: PAGE });
        const items = mergeMessages([], page.items.map((m) => normalizeIncoming(m, userId)));
        setState((v) => ({
          ...v,
          phase: "ready",
          items,
          hasMoreBefore: page.hasMoreBefore,
          hasMoreAfter: page.hasMoreAfter,
          loadingOlder: false,
          loadingNewer: false,
          missed: [],
          intent: intent(items),
        }));
        if (params.around) flash(params.around);
      } catch (error) {
        setState((v) => ({ ...v, error: getApiErrorMessage(error, "Impossible de charger les messages.") }));
      }
    },
    [roomId, userId, flash],
  );

  /** « Revenir aux derniers messages » */
  const jumpToLatest = useCallback(() => {
    if (!stateRef.current.hasMoreAfter) {
      setState((v) => ({ ...v, intent: { type: "bottom", nonce: nonce() } }));
      return;
    }
    void replaceWindow({}, () => ({ type: "bottom", nonce: nonce() }));
  }, [replaceWindow]);

  /** Saut à un message (recherche, réponse citée) : déjà chargé, ou fenêtre rechargée autour de lui. */
  const jumpTo = useCallback(
    (id: number) => {
      if (stateRef.current.items.some((m) => m.id === id)) {
        setState((v) => ({ ...v, intent: { type: "message", id, nonce: nonce() } }));
        flash(id);
        return;
      }
      void replaceWindow({ around: id }, () => ({ type: "message", id, nonce: nonce() }));
    },
    [replaceWindow, flash],
  );

  // ── Envoi optimiste, `clientId` stable ──
  const dispatchSend = useCallback(
    async (item: PendingMessage) => {
      try {
        const sent = await ChatApi.send(roomId, {
          clientId: item.clientId,
          body: item.body,
          replyToId: item.replyToId,
          mentions: hasMentions(item.mentions) ? item.mentions : undefined,
          attachmentIds: item.attachmentIds?.length ? item.attachmentIds : undefined,
        });
        if (stateRef.current.hasMoreAfter) {
          setPending((p) => p.filter((x) => x.clientId !== item.clientId));
          void replaceWindow({}, () => ({ type: "bottom", nonce: nonce() }));
          return;
        }
        apply([{ ...sent, mine: true }]);
        setPending((p) => p.filter((x) => x.clientId !== item.clientId));
      } catch (error) {
        setPending((p) =>
          p.map((x) => (x.clientId === item.clientId ? { ...x, status: "failed", error: sendErrorMessage(error) } : x)),
        );
      }
    },
    [roomId, apply, replaceWindow],
  );

  const send = useCallback(
    (input: { body: string; replyToId?: number; mentions: MentionTargets; attachmentIds?: number[] }) => {
      const item: PendingMessage = {
        clientId: newClientId(),
        body: input.body,
        replyToId: input.replyToId,
        mentions: input.mentions,
        attachmentIds: input.attachmentIds,
        status: "sending",
        createdAt: new Date().toISOString(),
      };
      setPending((p) => [...p, item]);
      setState((v) => ({ ...v, intent: { type: "bottom", nonce: nonce() } }));
      void dispatchSend(item);
    },
    [dispatchSend],
  );

  /** Renvoi : MÊME `clientId` (aucun doublon si le premier envoi a en fait abouti). */
  const retry = useCallback(
    (clientId: string) => {
      const item = pending.find((x) => x.clientId === clientId);
      if (!item) return;
      const again: PendingMessage = { ...item, status: "sending", error: undefined };
      setPending((p) => p.map((x) => (x.clientId === clientId ? again : x)));
      void dispatchSend(again);
    },
    [pending, dispatchSend],
  );

  const discard = useCallback((clientId: string) => setPending((p) => p.filter((x) => x.clientId !== clientId)), []);

  // ── Temps réel ──
  useEffect(() => {
    void chatSocket.subscribe(roomId);

    const resync = async (rooms: number[]) => {
      if (!rooms.includes(roomId) || stateRef.current.phase !== "ready") return;
      try {
        const s = stateRef.current;
        if (s.items.length === 0) {
          await replaceWindow({}, () => ({ type: "bottom", nonce: nonce() }));
          return;
        }
        if (!s.hasMoreAfter) {
          let after = s.items[s.items.length - 1].id;
          for (let guard = 0; guard < 20; guard += 1) {
            const page = await ChatApi.messages(roomId, { after, limit: 100 });
            apply(page.items);
            if (!page.hasMoreAfter || page.items.length === 0) break;
            after = Math.max(...page.items.map((m) => m.id));
          }
        }
        // Rafraîchit les messages déjà affichés (modifications, suppressions, réactions manquées)
        const ids = stateRef.current.items.slice(-100).map((m) => m.id);
        for (let i = 0; i < ids.length; i += 50) {
          const { items } = await ChatApi.messagesByIds(roomId, ids.slice(i, i + 50));
          apply(items);
        }
      } catch (error) {
        // Exclusion ou perte de droits pendant la coupure : le salon n'est plus accessible
        const status = getApiErrorStatus(error);
        if (status === 403 || status === 404) onLostRef.current();
        /* sinon le prochain passage (polling, reconnexion) rattrape */
      }
    };

    const off = [
      chatSocket.on<ChatMessage>("message:new", (m) => apply([m])),
      chatSocket.on<ChatMessage>("message:updated", (m) => apply([m])),
      chatSocket.on<{ roomId: number; userId: number; name: string; ttlMs: number }>("typing", (p) => {
        if (p.roomId !== roomId || p.userId === userId) return;
        setTyping((current) => ({ ...current, [p.userId]: { name: p.name, until: Date.now() + p.ttlMs } }));
      }),
      chatSocket.on<{ roomId: number; userId: number; status: string }>("presence", (p) => {
        if (p.roomId === roomId) void queryClient.invalidateQueries({ queryKey: ["chat", "participants"] });
      }),
      chatSocket.on<{ roomId: number; muted: boolean }>("room:settings", (p) => {
        if (p.roomId !== roomId) return;
        queryClient.setQueryData<ChatRoomDetail>(["chat", "room", userId, roomId], (room) =>
          room ? { ...room, muted: p.muted } : room,
        );
        void queryClient.invalidateQueries({ queryKey: ["chat", "rooms"] });
      }),
      chatSocket.on<{ roomId: number }>("room:revoked", (p) => {
        if (p.roomId !== roomId) return;
        // Rechargement de l'état réel : droits réduits (lecture seule) ou perdus
        ChatApi.room(roomId)
          .then((room) => {
            if (room.state === "expired") onLostRef.current();
            else queryClient.setQueryData(["chat", "room", userId, roomId], room);
          })
          .catch((error: unknown) => {
            const status = getApiErrorStatus(error);
            // Accès retiré (exclusion, perte de rôle) : fermeture propre ; autre erreur : relecture au prochain passage
            if (status === 403 || status === 404) onLostRef.current();
            else void queryClient.invalidateQueries({ queryKey: ["chat", "room"] });
          });
      }),
      chatSocket.on<number[]>("resync", (rooms) => void resync(rooms)),
    ];
    return () => {
      off.forEach((fn) => fn());
      chatSocket.unsubscribe(roomId);
    };
  }, [roomId, userId, apply, replaceWindow, queryClient]);

  // Purge des indicateurs de saisie expirés
  const hasTyping = Object.keys(typing).length > 0;
  useEffect(() => {
    if (!hasTyping) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTyping((current) => {
        const next = Object.fromEntries(Object.entries(current).filter(([, v]) => v.until > now));
        return Object.keys(next).length === Object.keys(current).length ? current : next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [hasTyping]);

  const missedCount = missedMessageCount(state.missed, new Set(state.items.map((m) => m.id)), state.hasMoreAfter);

  const typingNames = useMemo(() => Object.values(typing).map((entry) => entry.name), [typing]);

  return {
    state,
    pending,
    highlightId,
    typingNames,
    missedCount,
    apply,
    reload,
    loadOlder,
    loadNewer,
    jumpToLatest,
    jumpTo,
    send,
    retry,
    discard,
  };
}
