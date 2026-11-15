import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "brand" | "info" | "warning" | "danger" | "violet";

// Tons pastel (DA validée : badges colorés mais peu saturés, texte foncé lisible)
const tones: Record<BadgeTone, string> = {
  neutral: "bg-gray-100 text-gray-700 ring-gray-200",
  brand: "bg-brand-100 text-brand-700 ring-brand-200",
  info: "bg-sky-50 text-sky-800 ring-sky-200",
  warning: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-red-50 text-red-700 ring-red-200",
  violet: "bg-violet-50 text-violet-800 ring-violet-200",
};

interface BadgeProps {
  tone?: BadgeTone;
  /** Classes de couleur personnalisées (ex. getDomainStyle) — remplacent le ton */
  colorClassName?: string;
  /** Petite puce colorée devant le libellé (statuts) */
  dot?: boolean;
  className?: string;
  children: ReactNode;
}

/** Pastille de statut / catégorie (rôles, domaines, états). */
const Badge = ({ tone = "neutral", colorClassName, dot = false, className = "", children }: BadgeProps) => (
  <span
    className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full ring-1 ring-inset whitespace-nowrap ${
      colorClassName ?? tones[tone]
    } ${className}`}
  >
    {dot && <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" aria-hidden="true" />}
    {children}
  </span>
);

export default Badge;
