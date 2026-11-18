import type { ReactNode } from "react";
import { EyeOff, MessageSquareReply } from "lucide-react";
import type { PublicOrganizationReview } from "../../interfaces/Engagement";
import { formatMonth, formatScore } from "../../utils/engagement";
import ReviewScores, { ORGANIZATION_CRITERIA } from "../engagement/ReviewScores";
import Badge from "../ui/Badge";
import Card from "../ui/Card";

interface OrganizationReviewCardProps {
  review: PublicOrganizationReview;
  /** Actions de l'équipe (répondre, contester) */
  actions?: ReactNode;
  /** Informations réservées à l'équipe (réponse masquée, contestation en cours) */
  teamNotes?: ReactNode;
}

/**
 * Avis publié reçu par une association : notes, commentaire, mois, réponse. Jamais d'auteur ni
 * d'événement ; commentaire et réponse rendus en texte (aucun HTML interprété).
 */
export default function OrganizationReviewCard({ review, actions, teamNotes }: OrganizationReviewCardProps) {
  const month = formatMonth(review.publishedMonth);
  const response = review.response;
  return (
    <Card as="li" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink tabular-nums">Note globale : {formatScore(review.overall)}</p>
        {month && <p className="text-xs text-ink-subtle">Publié en {month}</p>}
      </div>
      <ReviewScores criteria={ORGANIZATION_CRITERIA} values={review.criteria} />
      {review.comment && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{review.comment}</p>}

      {response && "body" in response && (
        <div className="rounded-xl border border-line bg-surface-muted p-3">
          <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-ink mb-1">
            <MessageSquareReply className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
            Réponse de l'association
            {response.hidden && (
              <Badge tone="warning">
                <EyeOff className="w-3 h-3" aria-hidden="true" />
                Masquée par la modération
              </Badge>
            )}
          </p>
          <p className="text-sm text-ink-muted whitespace-pre-line break-words">{response.body}</p>
        </div>
      )}
      {response && !("body" in response) && (
        <p className="text-xs text-ink-subtle">La réponse de l'association a été masquée par la modération.</p>
      )}

      {teamNotes}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </Card>
  );
}
