import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import Card from "./Card";

interface StatCardProps {
  label: string;
  /** Valeur issue de l'API ; `undefined` pendant le chargement */
  value: number | undefined;
  icon: LucideIcon;
  /** Détail sous la valeur (répartition, précision) */
  detail?: ReactNode;
}

/** Tuile de chiffre clé. N'affiche jamais de valeur inventée : « — » tant que la donnée manque. */
const StatCard = ({ label, value, icon: Icon, detail }: StatCardProps) => (
  <Card elevated>
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-ink-muted">{label}</p>
        <p className="mt-1 text-3xl font-bold text-ink tabular-nums">
          {value === undefined ? <span className="text-ink-subtle">—</span> : value.toLocaleString("fr-FR")}
        </p>
      </div>
      <span className="w-10 h-10 rounded-xl bg-brand-100 text-brand-700 flex items-center justify-center shrink-0" aria-hidden="true">
        <Icon className="w-5 h-5" />
      </span>
    </div>
    {detail && <div className="mt-3 text-xs text-ink-subtle">{detail}</div>}
  </Card>
);

export default StatCard;
