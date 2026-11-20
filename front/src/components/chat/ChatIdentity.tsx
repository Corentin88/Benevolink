import { useState } from "react";
import type { ChatRole, FeaturedBadge, PresenceStatus, PublicIdentity } from "../../interfaces/Chat";
import type { BadgeTier } from "../../interfaces/Engagement";
import { initialsOf, PRESENCE_LABELS, roleLabel } from "../../utils/chat";
import Badge, { type BadgeTone } from "../ui/Badge";
import BadgeMedal from "../engagement/BadgeMedal";

const ROLE_TONES: Record<ChatRole, BadgeTone> = {
  principal: "brand",
  co_organizer: "info",
  manager: "violet",
  volunteer: "neutral",
};

/** Rôle par un libellé (jamais seulement une couleur). */
export const RoleBadge = ({ role }: { role: ChatRole | null | undefined }) => (
  <Badge tone={role ? ROLE_TONES[role] : "neutral"}>{roleLabel(role)}</Badge>
);

const SIZES = { sm: "w-8 h-8 text-xs", md: "w-10 h-10 text-sm", lg: "w-14 h-14 text-base" } as const;

/** Photo (URL) ou initiales ; repli sur les initiales si l'image est illisible. */
export const Avatar = ({
  identity,
  size = "md",
}: {
  identity: Pick<PublicIdentity, "firstName" | "lastInitial" | "photo"> | null;
  size?: keyof typeof SIZES;
}) => {
  const [failed, setFailed] = useState(false);
  const photo = identity?.photo && !failed ? identity.photo : null;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-100 font-semibold text-brand-700 ${SIZES[size]}`}
      aria-hidden="true"
    >
      {photo ? (
        <img
          src={photo}
          alt=""
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        initialsOf(identity)
      )}
    </span>
  );
};

const PRESENCE_DOTS: Record<PresenceStatus, string> = {
  online: "bg-brand-600",
  away: "bg-amber-500",
  offline: "bg-gray-300",
};

/** Pastille de présence avec texte accessible. */
export const PresenceDot = ({ status, withLabel = false }: { status: PresenceStatus; withLabel?: boolean }) => (
  <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
    <span className={`h-2.5 w-2.5 rounded-full ${PRESENCE_DOTS[status]}`} aria-hidden="true" />
    <span className={withLabel ? undefined : "sr-only"}>{PRESENCE_LABELS[status]}</span>
  </span>
);

/** Badge mis en avant : médaille compacte avec nom lisible. */
export const FeaturedBadgeChip = ({ badge }: { badge: FeaturedBadge }) => (
  <span
    className="inline-flex items-center gap-1 rounded-full bg-gray-50 py-0.5 pr-2 pl-0.5 text-xs text-ink-muted ring-1 ring-inset ring-line"
    title={badge.refLabel ? `${badge.name} — ${badge.refLabel}` : badge.name}
  >
    <span className="relative inline-block h-6 w-6 shrink-0" aria-hidden="true">
      <span className="absolute inset-0 origin-top-left scale-[0.6]">
        <BadgeMedal badge={{ icon: badge.icon, tier: (badge.tier as BadgeTier | null) ?? null }} size="sm" />
      </span>
    </span>
    <span className="max-w-32 truncate">{badge.name}</span>
  </span>
);
