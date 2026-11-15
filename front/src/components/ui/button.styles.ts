/**
 * Styles des boutons du Design System Bénévolink.
 *
 * Séparé du composant <Button> pour pouvoir styler un <Link> de React Router
 * avec exactement les mêmes classes :
 *   <Link to="/club/create" className={buttonClasses({ variant: "primary" })}>…</Link>
 *
 * Variantes et tailles reprises des pages de référence :
 *  - md : boutons des modales Feedback (py-2.5, rounded-xl, text-sm)
 *  - sm : boutons « chips » des cartes Feedback (text-xs, rounded-lg, bordure)
 *  - lg : CTA pleine largeur (« Valider les feedbacks »)
 */

export type ButtonVariant = "primary" | "secondary" | "danger" | "danger-soft" | "ghost" | "dark";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "ds-motion inline-flex items-center justify-center gap-2 font-medium select-none " +
  "transition-colors duration-150 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white border border-brand-600 hover:bg-brand-700 hover:border-brand-700",
  secondary: "bg-surface text-ink-muted border border-line-strong hover:border-gray-400 hover:text-ink",
  danger: "bg-red-600 text-white border border-red-600 hover:bg-red-700 hover:border-red-700",
  // Action destructive secondaire (ex. « Supprimer » sur une carte) : la confirmation porte le rouge plein
  "danger-soft": "bg-surface text-red-700 border border-red-200 hover:bg-red-50 hover:border-red-300",
  ghost: "bg-transparent text-ink-muted border border-transparent hover:bg-gray-100 hover:text-ink",
  dark: "bg-gray-900 text-white border border-gray-900 hover:bg-gray-700 hover:border-gray-700",
};

const sizes: Record<ButtonSize, string> = {
  sm: "text-xs px-3 py-1.5 rounded-lg",
  md: "text-sm px-4 py-2.5 rounded-xl",
  lg: "text-sm sm:text-base px-6 py-3 rounded-xl",
};

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

export function buttonClasses({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
}: ButtonStyleOptions = {}): string {
  return [base, variants[variant], sizes[size], fullWidth ? "w-full" : "", className]
    .filter(Boolean)
    .join(" ");
}
