import { createElement } from "react";
import {
  Award,
  Compass,
  Crown,
  Flag,
  Footprints,
  Globe,
  HandHeart,
  HeartHandshake,
  Landmark,
  LifeBuoy,
  Lock,
  Medal,
  Shapes,
  Sprout,
  Tag,
  Users,
  UsersRound,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { BadgeDefinition, BadgeTier } from "../../interfaces/Engagement";
import { TIER_LABELS } from "../../utils/engagement";
import Badge from "../ui/Badge";

/** Icônes du catalogue (noms lucide stockés en base) ; inconnue = médaille générique. */
const ICONS: Record<string, LucideIcon> = {
  footprints: Footprints,
  sprout: Sprout,
  "heart-handshake": HeartHandshake,
  "hand-heart": HandHeart,
  landmark: Landmark,
  crown: Crown,
  "life-buoy": LifeBuoy,
  zap: Zap,
  shapes: Shapes,
  compass: Compass,
  globe: Globe,
  flag: Flag,
  users: Users,
  "users-round": UsersRound,
};

/** Familles à paliers : icône `category-<palier>`, `domain-<palier>`, `mobilization-<palier>`. */
function iconOf(name: string): LucideIcon {
  if (ICONS[name]) return ICONS[name];
  if (name.startsWith("category-")) return Tag;
  if (name.startsWith("domain-")) return Globe;
  if (name.startsWith("mobilization-")) return Users;
  return Award;
}

// Couleurs douces par palier (anneau + fond), texte foncé lisible
const TIER_STYLES: Record<BadgeTier, { medal: string; badge: string }> = {
  bronze: { medal: "bg-orange-50 text-orange-800 ring-orange-300", badge: "bg-orange-50 text-orange-800 ring-orange-200" },
  silver: { medal: "bg-slate-100 text-slate-700 ring-slate-300", badge: "bg-slate-100 text-slate-700 ring-slate-200" },
  gold: { medal: "bg-amber-50 text-amber-800 ring-amber-300", badge: "bg-amber-50 text-amber-800 ring-amber-200" },
};

/** Pastille du palier (Bronze, Argent, Or). */
export const TierBadge = ({ tier }: { tier: BadgeTier }) => (
  <Badge colorClassName={TIER_STYLES[tier].badge}>
    <Medal className="w-3 h-3" aria-hidden="true" />
    {TIER_LABELS[tier]}
  </Badge>
);

interface BadgeMedalProps {
  badge: Pick<BadgeDefinition, "icon" | "tier">;
  /** Badge non encore obtenu : grisé, cadenas */
  locked?: boolean;
  size?: "sm" | "md" | "lg";
}

const SIZES = { sm: "w-10 h-10", md: "w-14 h-14", lg: "w-16 h-16" } as const;
const ICON_SIZES = { sm: "w-5 h-5", md: "w-7 h-7", lg: "w-8 h-8" } as const;

/** Médaille d'un badge : icône du catalogue, anneau coloré selon le palier. Décorative. */
const BadgeMedal = ({ badge, locked = false, size = "md" }: BadgeMedalProps) => {
  const tone = locked
    ? "bg-gray-50 text-gray-400 ring-gray-200"
    : badge.tier
      ? TIER_STYLES[badge.tier].medal
      : "bg-brand-100 text-brand-700 ring-brand-200";
  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full ring-2 ring-inset shrink-0 ${SIZES[size]} ${tone}`}
      aria-hidden="true"
    >
      {createElement(iconOf(badge.icon), { className: ICON_SIZES[size] })}
      {locked && (
        <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-surface ring-1 ring-line-strong flex items-center justify-center">
          <Lock className="w-3 h-3 text-ink-subtle" />
        </span>
      )}
    </span>
  );
};

export default BadgeMedal;
