import { Link } from "react-router";
import { MessageCircle } from "lucide-react";
import { useRoomOfEvent } from "../../services/hooks/use-chat.service";
import { buttonClasses } from "../ui/button.styles";

/**
 * Lien « Conversation » d'un événement : affiché seulement si l'API confirme l'accès au salon
 * (réponse 200). Sinon rien : pas de bouton inutile.
 */
const EventConversationLink = ({ eventId, className = "" }: { eventId: number; className?: string }) => {
  const room = useRoomOfEvent(eventId);
  if (!room.data) return null;
  return (
    <Link
      to={`/mes-conversations/${room.data.id}`}
      className={buttonClasses({ variant: "secondary", size: "sm", className })}
    >
      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
      Conversation
      {room.data.unread > 0 && (
        <span className="rounded-full bg-brand-700 px-1.5 text-[11px] leading-4 text-white">
          <span className="sr-only">{room.data.unread} non lu{room.data.unread > 1 ? "s" : ""}</span>
          <span aria-hidden="true">{room.data.unread > 99 ? "99+" : room.data.unread}</span>
        </span>
      )}
    </Link>
  );
};

export default EventConversationLink;
