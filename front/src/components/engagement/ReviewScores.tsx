import { formatScore } from "../../utils/engagement";

export const ORGANIZATION_CRITERIA = [
  { key: "organization", label: "Organisation" },
  { key: "welcome", label: "Accueil" },
  { key: "communication", label: "Communication" },
] as const;

export const VOLUNTEER_CRITERIA = [
  { key: "punctuality", label: "Ponctualité" },
  { key: "communication", label: "Communication" },
  { key: "commitment", label: "Engagement" },
] as const;

interface ReviewScoresProps {
  criteria: readonly { key: string; label: string }[];
  /** Notes par clé de critère (objet de l'API) */
  values: object;
  /** Libellé sans note (« Pas encore évaluée » pour une association) */
  emptyLabel?: string;
}

/** Notes par critère (lecture seule) ; une note absente s'affiche « Pas encore évalué ». */
const ReviewScores = ({ criteria, values, emptyLabel }: ReviewScoresProps) => (
  <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2">
    {criteria.map((c) => (
      <div key={c.key} className="rounded-xl bg-surface-muted px-3 py-2">
        <dt className="text-xs text-ink-subtle">{c.label}</dt>
        <dd className="text-sm font-semibold text-ink tabular-nums">{formatScore((values as Record<string, number | null | undefined>)[c.key], emptyLabel)}</dd>
      </div>
    ))}
  </dl>
);

export default ReviewScores;
