import Badge from "../ui/Badge";
import type { EventStatus } from "../../interfaces/Event";
import { EVENT_STATUS_META } from "../../config/eventStatus";

const EventStatusBadge = ({ status, className }: { status: EventStatus; className?: string }) => {
  const meta = EVENT_STATUS_META[status] ?? EVENT_STATUS_META.draft;
  return (
    <Badge tone={meta.tone} dot className={className}>
      {meta.label}
    </Badge>
  );
};

export default EventStatusBadge;
