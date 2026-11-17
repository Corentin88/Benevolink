import { useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { Bell, BellOff, CheckCheck } from "lucide-react";
import Alert from "../ui/Alert";
import LoadingState from "../ui/LoadingState";
import NotificationItem from "./NotificationItem";
import { useOpenNotification } from "./useOpenNotification";
import { useDismiss } from "../../services/hooks/use-dismiss";
import {
  useNotificationActions,
  useRecentNotifications,
  useUnreadNotifications,
} from "../../services/hooks/use-notification.service";

const badgeLabel = (n: number) => (n > 99 ? "99+" : String(n));

/** Cloche de la barre de navigation : compteur non lu, notifications récentes, accès à l'historique. */
const NotificationBell = () => {
  const location = useLocation();
  // Panneau lié à la page où il a été ouvert : fermé à la navigation
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === location.key;
  const close = () => setOpenAt(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useDismiss(containerRef, open, close, buttonRef);

  const unread = useUnreadNotifications().data ?? 0;
  const recent = useRecentNotifications(open);
  const { markAllRead } = useNotificationActions();
  const openNotification = useOpenNotification(close);
  const items = recent.data?.items ?? [];

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications"}
        onClick={() => setOpenAt(open ? null : location.key)}
        className="relative inline-flex items-center justify-center w-10 h-10 rounded-full border border-line-strong bg-surface text-ink hover:border-gray-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-brand-700 text-white text-[11px] font-semibold leading-5 text-center ring-2 ring-surface"
            aria-hidden="true"
          >
            {badgeLabel(unread)}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Notifications récentes"
          className="fixed inset-x-4 top-[4.5rem] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96 bg-surface rounded-2xl border border-line shadow-card-hover z-50 flex flex-col max-h-[min(32rem,calc(100dvh-6rem))]"
        >
          <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-line">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markAllRead.mutate()}
                disabled={markAllRead.isPending}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline disabled:opacity-60"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Tout marquer comme lu
              </button>
            )}
          </div>
          <div className="overflow-y-auto p-2 flex-1">
            {recent.isLoading ? (
              <LoadingState label="Chargement…" className="py-6" />
            ) : recent.isError ? (
              <Alert>Impossible de charger les notifications.</Alert>
            ) : items.length === 0 ? (
              <div className="py-8 text-center text-sm text-ink-muted">
                <BellOff className="w-6 h-6 mx-auto mb-2 text-ink-subtle" aria-hidden="true" />
                Aucune notification pour le moment.
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {items.map((n) => (
                  <li key={n.id}>
                    <NotificationItem notification={n} onOpen={openNotification} compact />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-line p-2">
            <Link
              to="/mes-notifications"
              onClick={close}
              className="block text-center rounded-xl px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50"
            >
              Voir tout l'historique
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
