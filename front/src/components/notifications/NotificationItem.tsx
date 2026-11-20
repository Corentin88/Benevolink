import type { LucideIcon } from "lucide-react";
import {
  Heart,
  SearchCheck,
  BadgeCheck,
  CalendarClock,
  CalendarX,
  ClipboardCheck,
  ClipboardList,
  LogOut,
  MessageSquareWarning,
  AlarmClock,
  Award,
  Star,
  MessageSquareReply,
  Gavel,
  Building2,
  KeyRound,
  ShieldAlert,
  AtSign,
  Megaphone,
  FileWarning,
  Flag,
  MessageCircle,
  Pin,
  Reply,
  UserCog,
  Repeat,
  MailWarning,
  Hourglass,
  MessageSquareX,
  Ticket,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import type { InAppNotification, NotificationKind } from "../../interfaces/Notification";
import { formatFullDate, formatRelativeDate } from "../../utils/relative-date";
import Badge from "../ui/Badge";

const ICONS: Record<NotificationKind, { icon: LucideIcon; tone: string }> = {
  application_received: { icon: ClipboardList, tone: "bg-brand-50 text-brand-700" },
  late_withdrawal_review: { icon: LogOut, tone: "bg-amber-50 text-amber-700" },
  attendance_claim_received: { icon: MessageSquareWarning, tone: "bg-amber-50 text-amber-700" },
  reconfirmation_answered: { icon: CalendarClock, tone: "bg-sky-50 text-sky-700" },
  application_accepted: { icon: UserCheck, tone: "bg-brand-50 text-brand-700" },
  application_denied: { icon: UserX, tone: "bg-gray-100 text-gray-600" },
  waitlist_offer: { icon: Ticket, tone: "bg-violet-50 text-violet-700" },
  reconfirmation_requested: { icon: CalendarClock, tone: "bg-amber-50 text-amber-700" },
  engagement_cancelled: { icon: CalendarX, tone: "bg-red-50 text-red-700" },
  event_cancelled: { icon: CalendarX, tone: "bg-red-50 text-red-700" },
  attendance_claim_resolved: { icon: ClipboardCheck, tone: "bg-sky-50 text-sky-700" },
  mission_reminder: { icon: AlarmClock, tone: "bg-brand-50 text-brand-700" },
  waitlist_offer_reminder: { icon: Ticket, tone: "bg-violet-50 text-violet-700" },
  organization_invitation: { icon: UserPlus, tone: "bg-brand-50 text-brand-700" },
  organization_invitation_answered: { icon: Building2, tone: "bg-sky-50 text-sky-700" },
  organization_transfer_requested: { icon: KeyRound, tone: "bg-amber-50 text-amber-700" },
  organization_transfer_answered: { icon: KeyRound, tone: "bg-sky-50 text-sky-700" },
  organization_status_changed: { icon: ShieldAlert, tone: "bg-amber-50 text-amber-700" },
  organization_verification_changed: { icon: BadgeCheck, tone: "bg-brand-50 text-brand-700" },
  badge_awarded: { icon: Award, tone: "bg-amber-50 text-amber-700" },
  review_available: { icon: Star, tone: "bg-brand-50 text-brand-700" },
  review_published: { icon: Star, tone: "bg-sky-50 text-sky-700" },
  review_response_received: { icon: MessageSquareReply, tone: "bg-sky-50 text-sky-700" },
  review_moderation: { icon: Gavel, tone: "bg-amber-50 text-amber-700" },
  chat_messages: { icon: MessageCircle, tone: "bg-sky-50 text-sky-700" },
  chat_mention: { icon: AtSign, tone: "bg-brand-50 text-brand-700" },
  chat_reply: { icon: Reply, tone: "bg-sky-50 text-sky-700" },
  chat_announcement: { icon: Megaphone, tone: "bg-amber-50 text-amber-700" },
  chat_pinned: { icon: Pin, tone: "bg-sky-50 text-sky-700" },
  chat_digest: { icon: MessageCircle, tone: "bg-gray-100 text-gray-600" },
  chat_expiry_warning: { icon: Hourglass, tone: "bg-amber-50 text-amber-700" },
  event_co_organizer_designated: { icon: UserCog, tone: "bg-brand-50 text-brand-700" },
  event_co_organizer_removed: { icon: UserCog, tone: "bg-gray-100 text-gray-600" },
  principal_transfer_requested: { icon: Repeat, tone: "bg-amber-50 text-amber-700" },
  principal_transfer_answered: { icon: Repeat, tone: "bg-sky-50 text-sky-700" },
  chat_content_removed: { icon: MessageSquareX, tone: "bg-amber-50 text-amber-700" },
  chat_warning: { icon: MailWarning, tone: "bg-amber-50 text-amber-700" },
  chat_exclusion: { icon: ShieldAlert, tone: "bg-red-50 text-red-700" },
  chat_report_decision: { icon: Gavel, tone: "bg-sky-50 text-sky-700" },
  chat_report_received: { icon: Flag, tone: "bg-amber-50 text-amber-700" },
  account_suspension: { icon: ShieldAlert, tone: "bg-red-50 text-red-700" },
  attachment_rejected: { icon: FileWarning, tone: "bg-red-50 text-red-700" },
  followed_organization_event: { icon: Building2, tone: "bg-brand-50 text-brand-700" },
  favorite_seat_available: { icon: Heart, tone: "bg-brand-50 text-brand-700" },
  favorite_event_changed: { icon: CalendarClock, tone: "bg-amber-50 text-amber-700" },
  favorite_event_cancelled: { icon: CalendarX, tone: "bg-red-50 text-red-700" },
  favorite_reminder: { icon: Heart, tone: "bg-sky-50 text-sky-700" },
  saved_search_alert: { icon: SearchCheck, tone: "bg-brand-50 text-brand-700" },
};

/**
 * Ligne de notification (cloche et historique). Non lue : fond vert clair, titre en gras et
 * pastille. Le clic marque la notification lue puis ouvre la page concernée.
 */
const NotificationItem = ({
  notification: n,
  onOpen,
  compact = false,
}: {
  notification: InAppNotification;
  onOpen: (n: InAppNotification) => void;
  compact?: boolean;
}) => {
  const meta = ICONS[n.kind] ?? { icon: BadgeCheck, tone: "bg-gray-100 text-gray-600" };
  const unread = !n.read_at;
  return (
    <button
      type="button"
      onClick={() => onOpen(n)}
      className={`w-full text-left flex items-start gap-3 rounded-xl px-3 ${compact ? "py-2.5" : "py-3"} transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
        unread ? "bg-brand-50/70 hover:bg-brand-50" : "hover:bg-gray-50"
      }`}
    >
      <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center ${meta.tone}`} aria-hidden="true">
        <meta.icon className="w-4 h-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={`text-sm text-ink ${unread ? "font-semibold" : "font-medium"}`}>{n.title}</span>
          <time dateTime={n.created_at} title={formatFullDate(n.created_at)} className="shrink-0 text-xs text-ink-subtle">
            {formatRelativeDate(n.created_at)}
          </time>
        </span>
        <span className={`block text-sm text-ink-muted ${compact ? "line-clamp-2" : ""}`}>{n.body}</span>
        {n.actionable === false && (
          <Badge tone="neutral" className="mt-1.5">
            Déjà traitée ou expirée
          </Badge>
        )}
      </span>
      {unread && (
        <span className="mt-1.5 w-2 h-2 shrink-0 rounded-full bg-brand-600" aria-label="Non lue" />
      )}
    </button>
  );
};

export default NotificationItem;
