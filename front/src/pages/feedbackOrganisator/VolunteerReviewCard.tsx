import { useId } from "react";
import type { FeedbackVolunteer } from "../../interfaces/Feedback";
import Badge from "../../components/ui/Badge";
import Avatar from "../../components/ui/Avatar";
import Button from "../../components/ui/Button";
import RatingInput from "../../components/engagement/RatingInput";
import { formatMissionWhen } from "../../utils/discovery-format";
import { draftComplete, type ReviewDraft } from "../../utils/review-board";
import { formatLongDate } from "../../utils/relative-date";
import { COMMENT_MAX, CRITERIA, statusOf } from "./review-ui";

export type CardResult = { ok?: string; error?: string };

interface CardProps {
  volunteer: FeedbackVolunteer;
  draft: ReviewDraft;
  dirty: boolean;
  saving: boolean;
  result: CardResult | undefined;
  hasNext: boolean;
  onChange: (draft: ReviewDraft) => void;
  onSave: (next: boolean) => void;
}

/** Une carte par bénévole : saisie individuelle (trois notes + commentaire), enregistrée seule. */
export default function VolunteerReviewCard({ volunteer, draft, dirty, saving, result, hasNext, onChange, onSave }: CardProps) {
  const review = volunteer.review;
  const editable = volunteer.canSubmit || volunteer.canEdit;
  const complete = draftComplete(draft);
  const status = statusOf(volunteer);
  const titleId = useId();
  const commentId = useId();
  const helpId = useId();
  const missions = volunteer.missions ?? [];

  return (
    <article aria-labelledby={titleId} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5" data-cy="review-card">
      <header className="flex flex-wrap items-start gap-3 mb-4">
        <Avatar src={volunteer.profil_picture} first={volunteer.first_name} last={volunteer.last_name} size="md" />
        <div className="flex-1 min-w-0">
          <h2 id={titleId} tabIndex={-1} className="text-sm font-semibold text-gray-900 outline-none" data-review-card={volunteer.id}>
            {volunteer.first_name} {volunteer.last_name}
          </h2>
          {missions.length > 0 ? (
            <ul className="text-xs text-ink-muted">
              {missions.map((m, i) => (
                <li key={`${m.taskId}-${m.slotId ?? i}`}>
                  {m.taskName}
                  {m.start && m.end ? ` · ${formatMissionWhen(m.start, m.end)}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            volunteer.tasks.length > 0 && <p className="text-xs text-ink-muted">{volunteer.tasks.join(" · ")}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={status.tone} dot>
            {status.label}
          </Badge>
          {dirty && editable && <Badge tone="warning">Non enregistrée</Badge>}
        </div>
      </header>

      <div className="space-y-2">
        {CRITERIA.map((c) => (
          <RatingInput
            key={c.key}
            label={c.label}
            value={draft.scores[c.key]}
            disabled={!editable || saving}
            onChange={(n) => onChange({ ...draft, scores: { ...draft.scores, [c.key]: n } })}
          />
        ))}
      </div>

      <label htmlFor={commentId} className="block mt-4 text-sm text-ink-muted">
        Commentaire (facultatif)
      </label>
      <textarea
        id={commentId}
        rows={3}
        maxLength={COMMENT_MAX}
        disabled={!editable || saving}
        aria-describedby={helpId}
        value={draft.comment}
        onChange={(e) => onChange({ ...draft, comment: e.target.value })}
        className="mt-1 w-full px-3 py-2.5 text-sm text-gray-800 border border-line-strong rounded-xl resize-y focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:bg-gray-50"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
        <p id={helpId} className="text-xs text-ink-muted">
          {volunteer.isSelf
            ? "Un membre de l’équipe ne peut pas évaluer sa propre participation."
            : editable
              ? `Modifiable jusqu’à la révélation, au plus tard le ${formatLongDate(volunteer.window.deadlineAt)}.`
              : review?.publishedAt
                ? `Publiée le ${formatLongDate(review.publishedAt)} : elle n'est plus modifiable.`
                : review
                  ? `Publication au plus tard le ${formatLongDate(volunteer.window.deadlineAt)}.`
                  : `Délai dépassé le ${formatLongDate(volunteer.window.deadlineAt)} : plus aucune évaluation possible.`}
        </p>
        <span className="text-xs text-ink-muted">
          {draft.comment.length} / {COMMENT_MAX}
        </span>
      </div>

      {result?.error && (
        <p role="alert" className="text-sm text-red-700 mt-2">
          {result.error}
        </p>
      )}
      {result?.ok && !dirty && <p className="text-sm text-brand-700 mt-2">{result.ok}</p>}

      {editable && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Button className="sm:flex-1" disabled={!complete || !dirty} loading={saving} onClick={() => onSave(false)}>
            {review ? "Enregistrer les modifications" : "Enregistrer l’évaluation"}
          </Button>
          {hasNext && (
            <Button variant="secondary" className="sm:flex-1" disabled={!complete || !dirty || saving} onClick={() => onSave(true)}>
              Enregistrer et passer au suivant
            </Button>
          )}
        </div>
      )}
      {editable && !complete && <p className="mt-1 text-xs text-ink-muted">Les trois notes sont nécessaires pour enregistrer.</p>}
    </article>
  );
}
