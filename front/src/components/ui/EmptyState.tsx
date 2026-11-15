import type { ReactNode } from "react";
import { Link } from "react-router";
import { Inbox, Info } from "lucide-react";
import Card from "./Card";
import { buttonClasses } from "./button.styles";

interface EmptyStateProps {
  title: string;
  description: string;
  /** Icône (lucide) affichée dans la pastille — boîte vide par défaut */
  icon?: ReactNode;
  /** Information importante, affichée dans un encadré ambre (style Feedback) */
  hint?: string;
  action?: { label: string; to: string; icon?: ReactNode };
}

/**
 * État vide du Design System.
 *
 * Remplace progressivement components/EmptyState.tsx : l'ancien composant reste
 * en place tant que la page Notifications (référence) l'utilise, afin de ne pas
 * modifier son rendu sans validation.
 */
const UiEmptyState = ({ title, description, icon, hint, action }: EmptyStateProps) => (
  <Card elevated className="text-center py-10 sm:py-12">
    <div className="max-w-md mx-auto">
      <div
        className="w-16 h-16 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mx-auto mb-4"
        aria-hidden="true"
      >
        {icon ?? <Inbox className="w-8 h-8" />}
      </div>
      <h2 className="text-xl sm:text-2xl font-semibold text-ink mb-2">{title}</h2>
      <p className="text-ink-muted mb-5">{description}</p>

      {hint && (
        <p className="flex items-start gap-2 text-left text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 mb-6">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{hint}</span>
        </p>
      )}

      {action && (
        <Link to={action.to} className={buttonClasses({ variant: "primary", size: "lg" })}>
          {action.icon}
          {action.label}
        </Link>
      )}
    </div>
  </Card>
);

export default UiEmptyState;
