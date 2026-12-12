import { Link } from "react-router";
import { MessageCircle } from "lucide-react";
import { useChatUnread } from "../../services/hooks/use-chat.service";
import { badgeCount } from "../../utils/chat";

/** Icône « Mes conversations » de la barre de navigation, avec le total des messages non lus. */
const ChatUnreadButton = () => {
  const total = useChatUnread().data?.total ?? 0;
  return (
    <Link
      to="/mes-conversations"
      aria-label={total > 0 ? `Mes conversations, ${total} message${total > 1 ? "s" : ""} non lu${total > 1 ? "s" : ""}` : "Mes conversations"}
      className="relative inline-flex items-center justify-center w-10 h-10 rounded-full border border-line-strong bg-surface text-ink hover:border-gray-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <MessageCircle className="w-5 h-5" aria-hidden="true" />
      {total > 0 && (
        <span
          className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-brand-700 text-white text-[11px] font-semibold leading-5 text-center ring-2 ring-surface"
          aria-hidden="true"
        >
          {badgeCount(total)}
        </span>
      )}
    </Link>
  );
};

export default ChatUnreadButton;
