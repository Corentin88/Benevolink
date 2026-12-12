import { useState } from "react";
import { Link } from "react-router";
import { Bell, CheckCheck, Settings } from "lucide-react";
import { buttonClasses } from "../../components/ui/button.styles";
import PageHeader from "../../components/Header";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import UiEmptyState from "../../components/ui/EmptyState";
import NotificationItem from "../../components/notifications/NotificationItem";
import { useOpenNotification } from "../../components/notifications/useOpenNotification";
import {
  useNotificationActions,
  useNotificationHistory,
  useUnreadNotifications,
} from "../../services/hooks/use-notification.service";
import { getApiErrorMessage } from "../../services/utils/api-error";

type Filter = "all" | "unread";

/** Historique des notifications du compte connecté (lot 5a), paginé. */
const MyNotificationsPage = () => {
  const [filter, setFilter] = useState<Filter>("all");
  const history = useNotificationHistory(filter === "unread");
  const unread = useUnreadNotifications().data ?? 0;
  const { markAllRead } = useNotificationActions();
  const openNotification = useOpenNotification();
  const items = history.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader
        title="Mes notifications"
        subtitle="Candidatures, missions et suivis qui vous concernent"
        maxWidth="max-w-3xl"
        backButton={{ fallbackTo: "/", label: "Accueil" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterChips
              label="Afficher"
              options={[
                { value: "all", label: "Toutes" },
                { value: "unread", label: "Non lues", count: unread },
              ]}
              value={filter}
              onChange={setFilter}
            />
            <div className="flex flex-wrap items-center gap-2">
              {unread > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<CheckCheck className="w-4 h-4" />}
                  loading={markAllRead.isPending}
                  onClick={() => markAllRead.mutate()}
                >
                  Tout marquer comme lu
                </Button>
              )}
              <Link to="/parametres#notifications" className={buttonClasses({ variant: "ghost", size: "sm" })}>
                <Settings className="w-4 h-4" aria-hidden="true" />
                Préférences
              </Link>
            </div>
          </div>
          {markAllRead.isError && <Alert>{getApiErrorMessage(markAllRead.error, "L'opération a échoué.")}</Alert>}

          {history.isLoading ? (
            <LoadingState label="Chargement des notifications…" className="py-10" />
          ) : history.isError ? (
            <Alert>{getApiErrorMessage(history.error, "Impossible de charger vos notifications.")}</Alert>
          ) : items.length === 0 ? (
            <UiEmptyState
              icon={<Bell className="w-6 h-6" />}
              title={filter === "unread" ? "Tout est lu" : "Aucune notification"}
              description={
                filter === "unread"
                  ? "Vous avez consulté toutes vos notifications."
                  : "Vous serez prévenu ici des candidatures, décisions et changements qui vous concernent."
              }
            />
          ) : (
            <Card flush className="p-2">
              <ul className="flex flex-col gap-1">
                {items.map((n) => (
                  <li key={n.id}>
                    <NotificationItem notification={n} onOpen={openNotification} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {history.hasNextPage && (
            <div className="flex justify-center">
              <Button variant="secondary" loading={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
                Afficher plus
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default MyNotificationsPage;
