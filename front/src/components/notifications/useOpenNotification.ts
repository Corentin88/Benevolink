import { useNavigate } from "react-router";
import type { InAppNotification } from "../../interfaces/Notification";
import { useNotificationActions } from "../../services/hooks/use-notification.service";

/**
 * Ouvre une notification : la marque lue puis navigue vers son lien interne. La page ouverte
 * revérifie les droits (un événement devenu inaccessible affiche son propre message).
 */
export function useOpenNotification(after?: () => void) {
  const navigate = useNavigate();
  const { markRead } = useNotificationActions();
  return (n: InAppNotification) => {
    if (!n.read_at) markRead.mutate(n.id);
    after?.();
    // Lien interne uniquement (jamais d'URL externe)
    if (n.link.startsWith("/") && !n.link.startsWith("//")) navigate(n.link);
  };
}
