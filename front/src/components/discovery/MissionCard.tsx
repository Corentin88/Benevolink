import { Link } from "react-router";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import Badge from "../ui/Badge";
import FavoriteButton from "./FavoriteButton";
import type { MissionCardData } from "../../interfaces/Discovery";
import { useCategoryLabel } from "../../services/hooks/use-mission-category.service";
import {
  PHASE_NAMES,
  formatDistance,
  formatDuration,
  formatMissionWhen,
  missionSeatsMeta,
  urgencyBadge,
} from "../../utils/discovery-format";

const PHASE_TONES = { before: "info", during: "brand", after: "violet" } as const;

/** Carte d'une mission (créneau) : toute la carte mène à la fiche de l'événement, le cœur est indépendant. */
const MissionCard = ({ mission, className = "" }: { mission: MissionCardData; className?: string }) => {
  const categoryLabel = useCategoryLabel();
  const seats = missionSeatsMeta(mission.availability, mission.freeSeats);
  const urgency = mission.availability === "open" || mission.availability === "full" ? urgencyBadge(mission.urgency) : null;
  const distance = formatDistance(mission.distanceKm);
  const place = [mission.city, distance].filter(Boolean).join(" · ");
  const category = mission.category ?? mission.categories[0];

  return (
    <article
      data-cy="mission-card"
      className={`ds-motion relative flex h-full min-w-0 flex-col gap-2 rounded-2xl border border-line bg-surface p-3.5 shadow-card transition-[box-shadow,border-color] duration-200 hover:border-brand-200 hover:shadow-card-hover focus-within:ring-2 focus-within:ring-brand-500/60 sm:p-4 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={PHASE_TONES[mission.phase]}>{PHASE_NAMES[mission.phase]}</Badge>
          {category && <Badge tone="neutral">{categoryLabel(category)}</Badge>}
        </div>
        <FavoriteButton
          kind="slot"
          id={mission.slotId}
          initial={mission.favorite}
          name={mission.name}
          className="-mt-1 -mr-1 shrink-0 bg-gray-50"
        />
      </div>
      <h3 className="min-h-[2.75em] text-base font-semibold leading-snug text-ink">
        <Link to={`/event/${mission.event.id}`} className="line-clamp-2 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
          {mission.name}
        </Link>
      </h3>
      {mission.event.demo && <Badge className="self-start">Démo</Badge>}
      <p className="truncate text-xs text-ink-muted">
        {mission.event.name}
        {mission.event.organization && (
          <>
            {" · "}
            <Link
              to={`/club/${mission.event.organization.id}`}
              className="relative z-10 font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
            >
              {mission.event.organization.name}
            </Link>
          </>
        )}
      </p>
      <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
        <span>{formatMissionWhen(mission.start, mission.end, mission.event.timezone)}</span>
      </p>
      <p className="flex items-center gap-1.5 text-xs text-ink-muted">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Durée : {formatDuration(mission.durationMinutes)}
      </p>
      {(place || mission.specificAddress) && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {place && <span>{place}</span>}
          {mission.specificAddress && <Badge tone="info">Adresse spécifique</Badge>}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2.5">
        <Badge tone={seats.tone}>{seats.label}</Badge>
        {urgency && <Badge tone={urgency.tone}>{urgency.label}</Badge>}
      </div>
    </article>
  );
};

export default MissionCard;
