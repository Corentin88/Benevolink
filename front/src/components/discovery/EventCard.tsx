import { Link } from "react-router";
import { CalendarDays, MapPin, Users } from "lucide-react";
import Badge from "../ui/Badge";
import CoverImage from "./CoverImage";
import FavoriteButton from "./FavoriteButton";
import type { EventCardData } from "../../interfaces/Discovery";
import { useCategoryLabel } from "../../services/hooks/use-mission-category.service";
import { formatCardDates, formatDistance, seatsMeta, urgencyBadge } from "../../utils/discovery-format";

export type EventCardVariant = "compact" | "standard" | "horizontal";

interface EventCardProps {
  event: EventCardData;
  variant?: EventCardVariant;
  className?: string;
  /** Survol / focus : synchronisation avec la carte */
  onHover?: (eventId: number | null) => void;
}

const STATUS_BADGE: Partial<Record<EventCardData["status"], string>> = {
  cancelled: "Annulé",
  end: "Terminé",
};

/**
 * Carte d'événement de la découverte : entièrement cliquable (lien étiré sur le titre), cœur et lien
 * de l'association indépendants. Ni karma, ni note, ni description, ni statistiques.
 */
const EventCard = ({ event, variant = "standard", className = "", onHover }: EventCardProps) => {
  const categoryLabel = useCategoryLabel();
  const urgency = urgencyBadge(event.urgency);
  const seats = event.status === "published" || event.status === "in_progress" ? seatsMeta(event) : null;
  const distance = formatDistance(event.distanceKm);
  const place = [event.city, distance].filter(Boolean).join(" · ");
  const horizontal = variant === "horizontal";
  const compact = variant === "compact";
  const categories = event.categories.slice(0, compact ? 1 : 2);
  const extra = event.categories.length - categories.length;
  const statusLabel = STATUS_BADGE[event.status];

  return (
    <article
      data-cy="event-card"
      onMouseEnter={() => onHover?.(event.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(event.id)}
      onBlur={() => onHover?.(null)}
      className={`ds-motion group relative flex h-full min-w-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition-[box-shadow,border-color] duration-200 hover:border-brand-200 hover:shadow-card-hover focus-within:ring-2 focus-within:ring-brand-500/60 ${
        horizontal ? "flex-row" : "flex-col"
      } ${className}`}
    >
      <div
        className={`relative shrink-0 overflow-hidden bg-brand-50 ${
          horizontal ? "w-32 sm:w-52" : compact ? "aspect-[16/8]" : "aspect-[16/9]"
        }`}
      >
        <CoverImage
          image={event.image}
          types={event.types}
          sizes={horizontal ? "208px" : "(min-width: 1024px) 320px, 90vw"}
          className="transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
        />
        {event.types[0] && (
          <span className="absolute left-2 top-2 max-w-[70%]">
            <Badge colorClassName="bg-white/95 text-brand-700 ring-black/5 shadow-sm" className="max-w-full truncate">
              <span className="truncate">{event.types[0]}</span>
            </Badge>
          </span>
        )}
        <FavoriteButton kind="event" id={event.id} initial={event.favorite} name={event.name} className="absolute right-2 top-2" />
      </div>

      <div className={`flex min-w-0 flex-1 flex-col gap-1.5 ${compact ? "p-3" : "p-3.5 sm:p-4"}`}>
        <h3 className={`font-semibold leading-snug text-ink ${compact ? "text-sm" : "min-h-[2.75em] text-base"}`}>
          <Link
            to={`/event/${event.id}`}
            className="line-clamp-2 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {event.name}
          </Link>
        </h3>
        {event.demo && <Badge className="self-start">Démo</Badge>}
        {event.organization && (
          <Link
            to={`/club/${event.organization.id}`}
            className="relative z-10 w-fit max-w-full truncate text-xs font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
          >
            {event.organization.name}
          </Link>
        )}
        <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
          <span className="truncate">{formatCardDates(event.start, event.end, event.timezone)}</span>
        </p>
        {place && (
          <p className="flex items-center gap-1.5 text-xs text-ink-muted">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{place}</span>
          </p>
        )}
        {!compact && categories.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label="Catégories de mission">
            {categories.map((c) => (
              <li key={c}>
                <Badge tone="neutral">{categoryLabel(c)}</Badge>
              </li>
            ))}
            {extra > 0 && (
              <li>
                <Badge tone="neutral">+{extra}</Badge>
              </li>
            )}
          </ul>
        )}
        {(seats || urgency || statusLabel) && (
          <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2.5">
            {statusLabel && <Badge tone="neutral">{statusLabel}</Badge>}
            {seats && (
              <Badge tone={seats.tone} className="gap-1">
                <Users className="h-3 w-3" aria-hidden="true" />
                {seats.label}
              </Badge>
            )}
            {urgency && <Badge tone={urgency.tone}>{urgency.label}</Badge>}
          </div>
        )}
      </div>
    </article>
  );
};

export default EventCard;
