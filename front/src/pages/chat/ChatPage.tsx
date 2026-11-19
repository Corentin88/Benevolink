import { useCallback, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import LoadingState from "../../components/ui/LoadingState";
import { buttonClasses } from "../../components/ui/button.styles";
import ChatRoomList from "../../components/chat/ChatRoomList";
import ConversationView from "../../components/chat/ConversationView";
import { useChatRoom, useRoomOfEvent } from "../../services/hooks/use-chat.service";
import { getApiErrorStatus } from "../../services/utils/api-error";
import { useAuthStore } from "../../store/auth.store";

const LIST_PATH = "/mes-conversations";

const positiveInt = (value: string | null | undefined): number | null => {
  const n = Number(value);
  return value && Number.isInteger(n) && n > 0 ? n : null;
};

const Placeholder = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true">
      <MessageCircle className="h-7 w-7" />
    </span>
    <h2 className="text-lg font-semibold text-ink">{title}</h2>
    {children}
  </div>
);

/** Résolution `?event=<id>` : redirige vers le salon de l'événement s'il est accessible. */
const EventRoomRedirect = ({ eventId }: { eventId: number }) => {
  const query = useRoomOfEvent(eventId);
  if (query.data) return <Navigate to={`${LIST_PATH}/${query.data.id}`} replace />;
  if (query.isLoading) return <LoadingState label="Recherche de la conversation…" />;
  return (
    <Placeholder title="Conversation indisponible">
      <p className="max-w-sm text-sm text-ink-muted">
        Cet événement n'a pas de conversation accessible avec votre compte (elle est réservée aux participants et à
        l'équipe, et disparaît une semaine après la fin de l'événement).
      </p>
      <Link to={`/event/${eventId}`} className={buttonClasses({ variant: "secondary" })}>
        Voir l'événement
      </Link>
    </Placeholder>
  );
};

const RoomPane = ({ roomId, focusId, userId }: { roomId: number; focusId: number | null; userId: number | null }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const query = useChatRoom(roomId);

  const onAccessLost = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["chat"] });
    navigate(LIST_PATH, { replace: true, state: { accessLost: true } });
  }, [queryClient, navigate]);

  if (query.isLoading) return <LoadingState label="Chargement de la conversation…" />;
  const status = getApiErrorStatus(query.error);
  if (status === 403 || status === 404 || query.data?.state === "expired") {
    return (
      <Placeholder title="Conversation indisponible">
        <p className="max-w-sm text-sm text-ink-muted">
          Cette conversation n'existe plus ou vous n'y avez plus accès. Les conversations sont supprimées une semaine après
          la fin de l'événement.
        </p>
        <Link to={LIST_PATH} className={buttonClasses({ variant: "secondary" })}>
          Retour à mes conversations
        </Link>
      </Placeholder>
    );
  }
  if (query.isError || !query.data) {
    return (
      <div className="p-4">
        <Alert>
          <span>Impossible de charger la conversation. </span>
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            Réessayer
          </Button>
        </Alert>
      </div>
    );
  }
  return (
    <ConversationView
      key={`${query.data.id}:${focusId ?? 0}`}
      room={query.data}
      userId={userId}
      focusId={focusId}
      backTo={LIST_PATH}
      onAccessLost={onAccessLost}
    />
  );
};

/** « Mes conversations » : liste des salons à gauche, conversation à droite (mobile : l'un ou l'autre). */
const ChatPage = () => {
  const params = useParams();
  const [search] = useSearchParams();
  const location = useLocation();
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const roomId = positiveInt(params.roomId);
  const focusId = positiveInt(search.get("message"));
  const eventId = positiveInt(search.get("event"));
  const accessLost = (location.state as { accessLost?: boolean } | null)?.accessLost;

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-0 flex-col">
      {accessLost && !roomId && (
        <div className="px-3 pt-3 sm:px-4">
          <Alert>Vous n'avez plus accès à cette conversation.</Alert>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Liste des conversations"
          className={`${roomId || eventId ? "hidden lg:flex" : "flex"} w-full min-h-0 shrink-0 flex-col border-r border-line lg:w-80 xl:w-96`}
        >
          <ChatRoomList activeRoomId={roomId} />
        </aside>
        <div className={`${roomId || eventId ? "flex" : "hidden lg:flex"} min-h-0 min-w-0 flex-1 flex-col`}>
          {roomId ? (
            <RoomPane roomId={roomId} focusId={focusId} userId={userId} />
          ) : eventId ? (
            <EventRoomRedirect eventId={eventId} />
          ) : (
            <Placeholder title="Sélectionnez une conversation">
              <p className="max-w-sm text-sm text-ink-muted">
                Chaque événement a sa conversation, ouverte à l'équipe et aux bénévoles affectés.
              </p>
            </Placeholder>
          )}
        </div>
      </div>
    </div>
  );
};

export default ChatPage;
