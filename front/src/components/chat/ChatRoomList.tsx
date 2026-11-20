import { useState } from "react";
import { Link } from "react-router";
import { BellOff, MessageCircle } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import FilterChips from "../ui/FilterChips";
import LoadingState from "../ui/LoadingState";
import SearchField from "../ui/SearchField";
import { RoleBadge } from "./ChatIdentity";
import { useChatRooms, useDebounced } from "../../services/hooks/use-chat.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import type { ChatRoomSummary, RoomFilter } from "../../interfaces/Chat";
import { badgeCount, ROOM_STATE_LABELS } from "../../utils/chat";
import { formatRelativeDate } from "../../utils/relative-date";

const FILTERS: { value: RoomFilter; label: string }[] = [
  { value: "all", label: "Toutes" },
  { value: "unread", label: "Non lues" },
  { value: "active", label: "En cours" },
  { value: "ended", label: "Terminées" },
];

const RoomRow = ({ room, active }: { room: ChatRoomSummary; active: boolean }) => (
  <Link
    to={`/mes-conversations/${room.id}`}
    aria-current={active ? "page" : undefined}
    className={`flex items-start gap-3 rounded-xl border px-3 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
      active ? "border-brand-200 bg-brand-50" : "border-transparent hover:bg-gray-50"
    }`}
  >
    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700" aria-hidden="true">
      <MessageCircle className="h-4 w-4" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex items-start justify-between gap-2">
        <span className={`truncate text-sm ${room.unread > 0 ? "font-semibold text-ink" : "font-medium text-ink"}`}>
          {room.event.name ?? "Événement"}
        </span>
        {room.lastMessageAt && (
          <time dateTime={room.lastMessageAt} className="shrink-0 text-xs text-ink-subtle">
            {formatRelativeDate(room.lastMessageAt)}
          </time>
        )}
      </span>
      {room.organization && <span className="block truncate text-xs text-ink-muted">{room.organization.name}</span>}
      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <RoleBadge role={room.role} />
        {room.state !== "open" && (
          <Badge tone={room.state === "team_only" ? "warning" : "neutral"}>{ROOM_STATE_LABELS[room.state]}</Badge>
        )}
        {room.muted && (
          <span className="inline-flex items-center gap-1 text-xs text-ink-subtle">
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">Notifications en silencieux</span>
          </span>
        )}
        {room.unread > 0 && (
          <span
            className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-brand-700 px-1.5 text-[11px] font-semibold leading-5 text-white"
            aria-label={`${room.unread} message${room.unread > 1 ? "s" : ""} non lu${room.unread > 1 ? "s" : ""}`}
          >
            {badgeCount(room.unread)}
          </span>
        )}
      </span>
    </span>
  </Link>
);

/** Liste des salons : recherche, filtres, pagination par curseur. */
const ChatRoomList = ({ activeRoomId }: { activeRoomId: number | null }) => {
  const [filter, setFilter] = useState<RoomFilter>("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const query = useChatRooms(filter, q);
  const rooms = query.data?.pages.flatMap((page) => page.items) ?? [];
  const total = query.data?.pages[0]?.totalUnread ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex flex-col gap-3 border-b border-line p-3 sm:p-4">
        <h1 className="text-lg font-semibold text-ink">
          Mes conversations
          {total > 0 && <span className="ml-2 text-sm font-normal text-ink-muted">{total} non lu{total > 1 ? "s" : ""}</span>}
        </h1>
        <SearchField value={search} onChange={setSearch} label="Rechercher une conversation" placeholder="Événement ou association" />
        <FilterChips label="Filtrer les conversations" options={FILTERS} value={filter} onChange={setFilter} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {query.isLoading ? (
          <LoadingState label="Chargement des conversations…" className="py-10" />
        ) : query.isError ? (
          <div className="p-2">
            <Alert>
              <span>{getApiErrorMessage(query.error, "Impossible de charger vos conversations.")} </span>
              <button type="button" className="font-medium underline" onClick={() => void query.refetch()}>
                Réessayer
              </button>
            </Alert>
          </div>
        ) : rooms.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-ink-muted">
            <MessageCircle className="mx-auto mb-2 h-6 w-6 text-ink-subtle" aria-hidden="true" />
            {q || filter !== "all"
              ? "Aucune conversation ne correspond."
              : "Aucune conversation pour l'instant. Une conversation apparaît quand vous participez à un événement."}
          </div>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Conversations">
            {rooms.map((room) => (
              <li key={room.id}>
                <RoomRow room={room} active={room.id === activeRoomId} />
              </li>
            ))}
          </ul>
        )}
        {query.hasNextPage && (
          <div className="p-2">
            <Button variant="secondary" fullWidth size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              Charger plus
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ChatRoomList;
