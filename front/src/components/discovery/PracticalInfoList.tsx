import type { ReactNode } from "react";
import { Accessibility, Bus, Coffee, Euro, GraduationCap, ParkingCircle, Shirt, User, Utensils, Wrench } from "lucide-react";
import type { PracticalInfo } from "../../interfaces/Discovery";
import { PRACTICAL_FLAGS, PRACTICAL_FLAG_LABELS, cleanPracticalInfo } from "../../utils/practical-info";

const ICONS: Record<(typeof PRACTICAL_FLAGS)[number], ReactNode> = {
  meal: <Utensils className="h-4 w-4" aria-hidden="true" />,
  drinks: <Coffee className="h-4 w-4" aria-hidden="true" />,
  parking: <ParkingCircle className="h-4 w-4" aria-hidden="true" />,
  accessible: <Accessibility className="h-4 w-4" aria-hidden="true" />,
  training: <GraduationCap className="h-4 w-4" aria-hidden="true" />,
  equipment: <Wrench className="h-4 w-4" aria-hidden="true" />,
  transport: <Bus className="h-4 w-4" aria-hidden="true" />,
  expenses: <Euro className="h-4 w-4" aria-hidden="true" />,
};

/** Affiche uniquement les informations pratiques renseignées ; rien si aucune. */
const PracticalInfoList = ({ info, className = "" }: { info: PracticalInfo | null | undefined; className?: string }) => {
  const clean = cleanPracticalInfo(info);
  if (!clean) return null;
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-ink-muted ${className}`} aria-label="Informations pratiques">
      {PRACTICAL_FLAGS.filter((f) => clean[f]).map((f) => (
        <li key={f} className="flex items-center gap-1.5">
          <span className="text-brand-600">{ICONS[f]}</span>
          {PRACTICAL_FLAG_LABELS[f]}
        </li>
      ))}
      {clean.dressCode && (
        <li className="flex items-center gap-1.5">
          <span className="text-brand-600">
            <Shirt className="h-4 w-4" aria-hidden="true" />
          </span>
          Tenue : {clean.dressCode}
        </li>
      )}
      {clean.minAge && (
        <li className="flex items-center gap-1.5">
          <span className="text-brand-600">
            <User className="h-4 w-4" aria-hidden="true" />
          </span>
          Âge minimum : {clean.minAge} ans
        </li>
      )}
    </ul>
  );
};

export default PracticalInfoList;
