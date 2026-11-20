import { io, type Socket } from "socket.io-client";
import { useAuthStore } from "../../store/auth.store";
import { API_URL } from "../utils/api-url";
import { refreshSession } from "../utils/session";

/**
 * Connexion temps réel du chat (lot 7b/7d), unique pour l'application.
 *
 * - Authentification : jeton d'accès en mémoire relu à CHAQUE (re)connexion. Jeton expiré ou
 *   session révoquée (`auth:expired`, `auth:revoked`, refus de connexion) : renouvellement de
 *   session partagé (`refreshSession`) puis reconnexion ; échec = plus de temps réel (REST et
 *   polling restent la source de vérité).
 * - Le serveur revérifie les droits à l'abonnement et à chaque diffusion : un salon perdu arrive
 *   en `room:revoked`. Aucune donnée n'est écrite par ce canal (tout passe par REST).
 * - Reconnexion : réabonnement automatique, puis événement local `resync` pour récupérer les
 *   messages manquants (`GET messages?after=`).
 */

type Listener = (payload: never) => void;

export type ChatSocketEvent =
  | "message:new"
  | "message:updated"
  /** Lot 7g : le fichier en attente du déposant passe disponible ou refusé */
  | "attachment:updated"
  | "typing"
  | "presence"
  | "room:revoked"
  | "room:settings"
  | "unread:changed"
  | "notifications:changed"
  /** Événements locaux */
  | "status"
  | "resync";

export type ConnectionStatus = "idle" | "connecting" | "online" | "offline";

const ACTIVITY_THROTTLE_MS = 60_000;

class ChatSocketManager {
  private socket: Socket | null = null;
  private readonly rooms = new Set<number>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private refreshing = false;
  private lastActivity = 0;
  status: ConnectionStatus = "idle";

  private setStatus(status: ConnectionStatus) {
    if (this.status === status) return;
    this.status = status;
    this.dispatch("status", status);
  }

  private dispatch(event: string, payload: unknown) {
    this.listeners.get(event)?.forEach((fn) => (fn as (p: unknown) => void)(payload));
  }

  on<T = unknown>(event: ChatSocketEvent, fn: (payload: T) => void) {
    const set = this.listeners.get(event) ?? new Set<Listener>();
    set.add(fn as Listener);
    this.listeners.set(event, set);
    return () => set.delete(fn as Listener);
  }

  /** Ouvre la connexion si une session est en mémoire (idempotent). */
  connect() {
    if (this.socket || !useAuthStore.getState().accessToken) return;
    let base: URL;
    try {
      base = new URL(API_URL || window.location.origin, window.location.origin);
    } catch {
      return;
    }
    const prefix = base.pathname.replace(/\/+$/, "");
    this.setStatus("connecting");
    const socket = io(`${base.origin}/chat`, {
      path: `${prefix}/socket.io`,
      withCredentials: true,
      transports: ["websocket", "polling"],
      // Jeton relu à chaque tentative (après renouvellement de session)
      auth: (cb) => cb({ token: useAuthStore.getState().accessToken ?? "" }),
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 15_000,
    });
    this.socket = socket;

    socket.on("ready", () => {
      this.setStatus("online");
      this.rooms.forEach((roomId) => socket.emit("room:subscribe", { roomId }));
      this.dispatch("resync", [...this.rooms]);
    });
    socket.on("disconnect", () => this.setStatus("offline"));
    // Erreur de transport (serveur injoignable) : socket.io retente seul ; la session n'est PAS renouvelée à chaque
    // tentative. Un refus d'authentification arrive par `auth:expired` / `auth:revoked` (renouvellement ci-dessous).
    socket.on("connect_error", () => this.setStatus("offline"));
    socket.on("auth:expired", () => void this.renew());
    socket.on("auth:revoked", () => void this.renew());
    for (const event of [
      "message:new",
      "message:updated",
      "attachment:updated",
      "typing",
      "presence",
      "room:revoked",
      "room:settings",
      "unread:changed",
      "notifications:changed",
    ])
      socket.on(event, (payload: unknown) => {
        if (event === "room:revoked") this.rooms.delete((payload as { roomId: number }).roomId);
        this.dispatch(event, payload);
      });
  }

  /** Renouvellement de session puis reconnexion ; sans session, le temps réel s'arrête. */
  private async renew() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      await refreshSession();
      const socket = this.socket;
      if (socket && !socket.connected) socket.connect();
    } catch {
      this.disconnect();
    } finally {
      this.refreshing = false;
    }
  }

  disconnect() {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.setStatus("idle");
  }

  /** Abonnement à un salon : accepté seulement si le serveur confirme les droits. */
  subscribe(roomId: number): Promise<{ ok: boolean; code?: string; state?: string }> {
    this.rooms.add(roomId);
    const socket = this.socket;
    if (!socket?.connected) return Promise.resolve({ ok: false, code: "OFFLINE" });
    return new Promise((resolve) => {
      socket.timeout(8_000).emit("room:subscribe", { roomId }, (err: unknown, ack: { ok: boolean; code?: string }) => {
        if (err) return resolve({ ok: false, code: "TIMEOUT" });
        if (!ack?.ok) this.rooms.delete(roomId);
        resolve(ack ?? { ok: false });
      });
    });
  }

  unsubscribe(roomId: number) {
    this.rooms.delete(roomId);
    this.socket?.emit("room:unsubscribe", { roomId });
  }

  /** Indicateur de saisie (éphémère, jamais stocké) */
  typing(roomId: number) {
    this.socket?.emit("typing", { roomId });
  }

  /** Activité de l'utilisateur (présence « en ligne » / « absent ») */
  activity() {
    const now = Date.now();
    if (now - this.lastActivity < ACTIVITY_THROTTLE_MS) return;
    this.lastActivity = now;
    this.socket?.emit("activity");
  }
}

export const chatSocket = new ChatSocketManager();
