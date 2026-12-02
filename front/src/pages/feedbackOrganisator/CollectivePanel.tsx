import { useId, useState } from "react";
import type { FeedbackVolunteer } from "../../interfaces/Feedback";
import Button from "../../components/ui/Button";
import RatingInput from "../../components/engagement/RatingInput";
import { draftComplete, RATING_LABELS, type ReviewDraft } from "../../utils/review-board";
import { COMMENT_MAX, CRITERIA, fullName } from "./review-ui";

/** Groupe préparé par le parcours collectif (récapitulatif avant confirmation). */
export interface Prepared {
  ids: number[];
  scopeLabel: string;
  excludedNames: string[];
  scores: ReviewDraft["scores"];
  comment: string;
}

/** Avancement d'un lot collectif (bénévoles enregistrés, total, échecs lisibles). */
export interface BatchState {
  done: number;
  total: number;
  failed: string[];
}

interface CollectiveProps {
  eventName: string;
  candidates: FeedbackVolunteer[];
  excludedInfo: { alreadyReviewed: number; self: number; closed: number };
  scopeLabel: string;
  prepared: Prepared | null;
  draftsReady: (ids: number[]) => FeedbackVolunteer[];
  batch: BatchState | null;
  running: boolean;
  onApply: (p: Prepared) => void;
  onBack: () => void;
  onPersonalize: (id: number) => void;
  onConfirm: () => void;
}

/**
 * Évaluation COLLECTIVE (action volontaire) : l'équipe choisit un groupe de bénévoles encore
 * évaluables, saisit des notes communes, vérifie un récapitulatif puis confirme. Chaque bénévole
 * reçoit SA propre évaluation (un appel par bénévole, mêmes règles que la saisie individuelle) ;
 * chacune reste personnalisable avant la confirmation.
 */
export default function CollectivePanel({
  eventName,
  candidates,
  excludedInfo,
  scopeLabel,
  prepared,
  draftsReady,
  batch,
  running,
  onApply,
  onBack,
  onPersonalize,
  onConfirm,
}: CollectiveProps) {
  const [unchecked, setUnchecked] = useState<Set<number>>(() => new Set());
  const [scores, setScores] = useState<ReviewDraft["scores"]>({});
  const [comment, setComment] = useState("");
  const commentId = useId();
  const selected = candidates.filter((v) => !unchecked.has(v.id));
  const complete = draftComplete({ scores, comment });
  const toggle = (id: number, checked: boolean) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (checked) next.delete(id);
      else next.add(id);
      return next;
    });

  if (prepared) {
    const ready = draftsReady(prepared.ids);
    return (
      <section aria-labelledby="collective-recap" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 space-y-4" data-cy="collective-recap">
        <h2 id="collective-recap" className="text-lg font-semibold text-ink">
          Vérifier avant d'enregistrer
        </h2>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-ink-muted">Événement</dt>
          <dd className="font-medium text-ink">{eventName}</dd>
          <dt className="text-ink-muted">Groupe</dt>
          <dd className="font-medium text-ink">{prepared.scopeLabel}</dd>
          <dt className="text-ink-muted">Bénévoles</dt>
          <dd className="font-medium text-ink" data-cy="collective-count">
            {ready.length} évaluation{ready.length > 1 ? "s" : ""} distincte{ready.length > 1 ? "s" : ""}
          </dd>
          {CRITERIA.map((c) => (
            <div key={c.key} className="contents">
              <dt className="text-ink-muted">{c.label}</dt>
              <dd className="font-medium text-ink">
                {prepared.scores[c.key]}/5 · {RATING_LABELS[prepared.scores[c.key] as number]}
              </dd>
            </div>
          ))}
          <dt className="text-ink-muted">Commentaire commun</dt>
          <dd className="text-ink break-words">{prepared.comment.trim() || "Aucun"}</dd>
          <dt className="text-ink-muted">Exclus du groupe</dt>
          <dd className="text-ink">{prepared.excludedNames.length ? prepared.excludedNames.join(", ") : "Aucun"}</dd>
        </dl>

        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium text-ink">Voir ou personnaliser les {ready.length} évaluations</summary>
          <ul className="mt-2 divide-y divide-line">
            {ready.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                <span className="text-ink">{fullName(v)}</span>
                <button type="button" className="text-xs font-medium text-brand-700 underline-offset-2 hover:underline" onClick={() => onPersonalize(v.id)}>
                  Personnaliser<span className="sr-only"> l'évaluation de {fullName(v)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>

        {batch && (
          <div role="status" aria-live="polite" className="space-y-1">
            <label htmlFor="collective-progress" className="text-sm text-ink">
              {running ? "Enregistrement" : "Terminé"} : {batch.done} / {batch.total}
            </label>
            <progress id="collective-progress" className="progress progress-success w-full" value={batch.done} max={batch.total} />
            {!running && batch.failed.length === 0 && (
              <p className="text-sm font-medium text-brand-700" data-cy="collective-done">
                {batch.done} évaluation{batch.done > 1 ? "s" : ""} enregistrée{batch.done > 1 ? "s" : ""}.
              </p>
            )}
            {!running && batch.failed.length > 0 && (
              <p role="alert" className="text-sm text-red-700">
                Non enregistrées : {batch.failed.join(" ; ")}. Les autres évaluations sont conservées ; vous pouvez réessayer.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className="sm:flex-1" loading={running} disabled={ready.length === 0} onClick={onConfirm} data-cy="collective-confirm">
            {batch && batch.failed.length > 0 && !running
              ? `Réessayer les ${ready.length} restantes`
              : `Confirmer et enregistrer ${ready.length} évaluation${ready.length > 1 ? "s" : ""}`}
          </Button>
          <Button variant="secondary" className="sm:flex-1" disabled={running} onClick={onBack}>
            {ready.length === 0 ? "Évaluer un autre groupe" : "Modifier le groupe ou les notes"}
          </Button>
        </div>
      </section>
    );
  }

  const excludedTotal = excludedInfo.alreadyReviewed + excludedInfo.self + excludedInfo.closed;
  return (
    <section aria-labelledby="collective-title" className="space-y-4" data-cy="collective-panel">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="collective-title" className="text-lg font-semibold text-ink">
            1. Groupe : {scopeLabel}
          </h2>
          <p className="text-sm text-ink-muted" data-cy="collective-selected">
            {selected.length} sélectionné{selected.length > 1 ? "s" : ""} sur {candidates.length}
          </p>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Choisissez le groupe avec les filtres Mission et Créneau ci-dessus. Seuls les bénévoles encore à évaluer sont proposés.
          {excludedTotal > 0 &&
            ` Non proposés : ${[
              excludedInfo.alreadyReviewed && `${excludedInfo.alreadyReviewed} déjà évalué${excludedInfo.alreadyReviewed > 1 ? "s" : ""}`,
              excludedInfo.closed && `${excludedInfo.closed} hors délai ou non retenu${excludedInfo.closed > 1 ? "s" : ""}`,
              excludedInfo.self && "vous-même",
            ]
              .filter(Boolean)
              .join(", ")}.`}
        </p>
        {candidates.length === 0 ? (
          <p className="mt-3 text-sm text-ink-muted">Aucun bénévole à évaluer dans ce groupe.</p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setUnchecked(new Set())}>
                Tout sélectionner
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setUnchecked(new Set(candidates.map((v) => v.id)))}>
                Tout désélectionner
              </Button>
            </div>
            <fieldset className="mt-3">
              <legend className="sr-only">Bénévoles du groupe</legend>
              <ul className="grid max-h-80 gap-1 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
                {candidates.map((v) => (
                  <li key={v.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-muted" data-cy="collective-volunteer">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm checkbox-success mt-0.5"
                        checked={!unchecked.has(v.id)}
                        onChange={(e) => toggle(v.id, e.target.checked)}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm text-ink">{fullName(v)}</span>
                        <span className="block truncate text-xs text-ink-muted">{[...new Set((v.missions ?? []).map((m) => m.taskName))].join(" · ")}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-ink mb-3">2. Notes communes</h2>
        <div className="space-y-2">
          {CRITERIA.map((c) => (
            <RatingInput key={c.key} label={c.label} value={scores[c.key]} onChange={(n) => setScores((prev) => ({ ...prev, [c.key]: n }))} />
          ))}
        </div>
        <label htmlFor={commentId} className="block mt-4 text-sm text-ink-muted">
          Commentaire commun (facultatif)
        </label>
        <textarea
          id={commentId}
          rows={2}
          maxLength={COMMENT_MAX}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="mt-1 w-full px-3 py-2.5 text-sm text-gray-800 border border-line-strong rounded-xl resize-y focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        />
        <p className="text-xs text-ink-muted">
          {comment.length} / {COMMENT_MAX}. Chaque bénévole recevra sa propre évaluation, modifiable avant la confirmation.
        </p>
        <Button
          className="mt-3"
          fullWidth
          disabled={!complete || selected.length === 0}
          onClick={() =>
            onApply({
              ids: selected.map((v) => v.id),
              scopeLabel,
              excludedNames: candidates.filter((v) => unchecked.has(v.id)).map(fullName),
              scores,
              comment,
            })
          }
          data-cy="collective-apply"
        >
          Appliquer aux {selected.length} bénévole{selected.length > 1 ? "s" : ""} sélectionné{selected.length > 1 ? "s" : ""}
        </Button>
        {!complete && <p className="mt-1 text-xs text-ink-muted">Les trois notes sont nécessaires.</p>}
      </div>
    </section>
  );
}
