import { NavLink } from "react-router";
import { ClipboardList, Eye, ListChecks, MessageCircle, Pencil, Star, UserCheck } from "lucide-react";
import { navPillClasses } from "../navigation/navLinkClasses";
import { useOneEvent } from "../../services/hooks/use-event.service";
import { useRoomOfEvent } from "../../services/hooks/use-chat.service";
import { eventManageLinks } from "../../utils/event-capabilities";

const ICONS = {
  view: Eye,
  edit: Pencil,
  tasks: ListChecks,
  applications: ClipboardList,
  attendance: UserCheck,
  reviews: Star,
  chat: MessageCircle,
} as const;

/**
 * Passage direct d'une page de gestion d'événement à l'autre (fiche, modification, tâches,
 * candidatures, participations, évaluations, conversation) sans repasser par la fiche. Liens
 * affichés selon les capacités du compte et l'état de l'événement : confort seulement, l'API
 * revérifie chaque action.
 */
export default function EventManageNav({ eventId }: { eventId: number }) {
  const event = useOneEvent(eventId);
  const room = useRoomOfEvent(eventId, !!event.data);
  if (!event.data) return null;
  const links = eventManageLinks(event.data, room.data?.id ?? null);
  if (links.length <= 1) return null;
  return (
    <nav aria-label="Gestion de l'événement" className="border-b border-line" data-cy="event-manage-nav">
      <ul className="flex gap-1 overflow-x-auto pb-2">
        {links.map((link) => {
          const Icon = ICONS[link.key];
          return (
            <li key={link.key} className="shrink-0">
              <NavLink to={link.to} end className={navPillClasses}>
                <Icon className="h-4 w-4" aria-hidden="true" />
                {link.label}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
