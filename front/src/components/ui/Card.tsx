import type { HTMLAttributes } from "react";

interface CardProps extends HTMLAttributes<HTMLElement> {
  /** Balise rendue : "article" pour un élément de liste autonome */
  as?: "div" | "article" | "section" | "li" | "ul";
  /** Ombre portée des cartes Notifications */
  elevated?: boolean;
  /** Survol des cartes Notifications : léger dégradé vert + soulèvement */
  interactive?: boolean;
  /** Retire le padding (cartes avec image pleine largeur, listes) */
  flush?: boolean;
}

/**
 * Surface de base du Design System (cartes Notifications / Feedback) :
 * fond blanc, coins rounded-2xl, contour gray-100.
 */
const Card = ({
  as: Tag = "div",
  elevated = false,
  interactive = false,
  flush = false,
  className = "",
  children,
  ...rest
}: CardProps) => {
  const classes = [
    "bg-surface rounded-2xl border border-line",
    flush ? "overflow-hidden" : "p-4 sm:p-5",
    elevated ? "shadow-card" : "",
    interactive
      ? "ds-motion transition-all duration-200 hover:shadow-card-hover hover:-translate-y-0.5 hover:bg-linear-to-b hover:from-brand-50/60 hover:to-brand-100 focus-within:ring-2 focus-within:ring-brand-500/60"
      : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Tag className={classes} {...rest}>
      {children}
    </Tag>
  );
};

export default Card;
