import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../store/auth.store";
import { chatSocket } from "../../services/chat/chat-socket";

/**
 * Connexion temps réel unique (montée une fois dans AppLayout) : ouverte tant qu'une session existe.
 * Le temps réel ne fait qu'accélérer l'actualisation : les compteurs et la cloche gardent leur
 * interrogation périodique (repli) et toute action passe par REST.
 */
const ChatRealtimeBridge = () => {
  const accessToken = useAuthStore((state) => state.accessToken);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (accessToken) chatSocket.connect();
    else chatSocket.disconnect();
  }, [accessToken]);

  useEffect(() => {
    const off = [
      chatSocket.on("notifications:changed", () => {
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      }),
      chatSocket.on("unread:changed", () => {
        void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
        void queryClient.invalidateQueries({ queryKey: ["chat", "rooms"] });
      }),
      chatSocket.on("message:new", () => {
        void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
      }),
      chatSocket.on("room:revoked", () => {
        void queryClient.invalidateQueries({ queryKey: ["chat", "rooms"] });
        void queryClient.invalidateQueries({ queryKey: ["chat", "unread"] });
      }),
    ];
    return () => off.forEach((fn) => fn());
  }, [queryClient]);

  // Présence : toute interaction signale l'activité (limitée à une émission par minute côté client)
  useEffect(() => {
    if (!accessToken) return;
    const onActivity = () => chatSocket.activity();
    const events = ["click", "keydown", "touchstart"] as const;
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, onActivity));
  }, [accessToken]);

  return null;
};

export default ChatRealtimeBridge;
