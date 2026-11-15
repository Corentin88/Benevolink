import type { ReactNode } from "react";

interface SectionHeaderProps {
  title: string;
  description?: ReactNode;
  /** Actions à droite (boutons) */
  actions?: ReactNode;
  /** Niveau de titre : h1 pour le titre d'une page, h2 pour une sous-section */
  as?: "h1" | "h2";
  className?: string;
}

/** Titre de page ou de section avec description et actions (empilés sur mobile). */
const SectionHeader = ({ title, description, actions, as: Heading = "h1", className = "" }: SectionHeaderProps) => (
  <div className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-6 ${className}`}>
    <div className="min-w-0">
      <Heading className={Heading === "h1" ? "text-2xl sm:text-3xl font-bold text-ink" : "text-lg font-semibold text-ink"}>
        {title}
      </Heading>
      {description && <p className="text-sm text-ink-muted mt-1">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>}
  </div>
);

export default SectionHeader;
