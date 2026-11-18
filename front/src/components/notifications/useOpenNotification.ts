import { useNavigate } from "react-router";
import type { InAppNotification } from "../../interfaces/Notification";
import { useNotificationActions } from "../../services/hooks/use-notification.service";
import { notificationTarget } from "../../utils/engagement";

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
    // Lien interne uniquement (jamais d'URL externe) ; anciens liens d'évaluation / badge redirigés
    const target = notificationTarget(n.kind, n.link);
    if (target.startsWith("/") && !target.startsWith("//")) navigate(target);
  };
}
