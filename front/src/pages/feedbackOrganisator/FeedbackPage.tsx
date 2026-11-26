import { useId, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useNavigate, useParams } from "react-router";
import type { FeedbackVolunteer, VolunteerCriteria } from "../../interfaces/Feedback";
import { useFeedbackOrganizator, useNotifications, useSaveVolunteerReview } from "../../services/hooks/use-feedback_organizator.service";
import { getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import { FeedbackOrganizatorApi } from "../../services/api/Feedback_organizator.api";
import ErrorPage from "../../components/error/erreur403";
import PageHeader from "../../components/Header";
import Badge, { type BadgeTone } from "../../components/ui/Badge";
import Avatar from "../../components/ui/Avatar";
import Button from "../../components/ui/Button";
import RatingInput from "../../components/engagement/RatingInput";
import { useLeaveWarning } from "../../components/images/useLeaveWarning";
import { formatMissionWhen } from "../../utils/discovery-format";
import {
  boardProgress,
  collectiveCandidates,
  collectiveExcluded,
  draftComplete,
  draftDirty,
  filterVolunteers,
  missionOptions,
  retryAfterMs,
  RATING_LABELS,
  type BoardFilters,
  type MissionOption,
  type BoardStatusFilter,
  type RatingKey,
  type ReviewDraft,
} from "../../utils/review-board";

const CRITERIA: { key: RatingKey; label: string }[] = [
  { key: "punctuality", label: "Ponctualité" },
  { key: "communication", label: "Communication" },
  { key: "commitment", label: "Engagement" },
];
const COMMENT_MAX = 1000;

const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

const selectClasses =
  "w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:bg-surface-muted disabled:text-ink-subtle";

/** Badge d'état d'après l'état explicite de l'API (lot 6e), puis le statut de l'avis. */
function statusOf(v: FeedbackVolunteer): { label: string; tone: BadgeTone } {
  if (v.state === "self") return { label: "Vous-même : pas d'auto-évaluation", tone: "neutral" };
  if (v.state === "not_eligible") return { label: "Participation non retenue", tone: "neutral" };
  const s = v.review?.status;
  if (s === "published") return { label: "Publiée", tone: "brand" };
  if (s === "hidden") return { label: "Masquée par la modération", tone: "danger" };
  if (s === "pending") return { label: v.canEdit ? "Enregistrée, en attente de révélation" : "Révélation en cours", tone: "info" };
  if (v.state === "expired") return { label: "Délai dépassé", tone: "neutral" };
  return { label: "À évaluer", tone: "warning" };
}

const savedDraft = (v: FeedbackVolunteer): ReviewDraft => ({ scores: { ...(v.review?.criteria ?? {}) }, comment: v.review?.comment ?? "" });

interface CardProps {
  volunteer: FeedbackVolunteer;
  draft: ReviewDraft;
  dirty: boolean;
  saving: boolean;
  result: { ok?: string; error?: string } | undefined;
  hasNext: boolean;
  onChange: (draft: ReviewDraft) => void;
  onSave: (next: boolean) => void;
}

/** Une carte par bénévole : saisie individuelle (trois notes + commentaire), enregistrée seule. */
function VolunteerReviewCard({ volunteer, draft, dirty, saving, result, hasNext, onChange, onSave }: CardProps) {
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
              ? `Modifiable jusqu’à la révélation, au plus tard le ${dateFr(volunteer.window.deadlineAt)}.`
              : review?.publishedAt
                ? `Publiée le ${dateFr(review.publishedAt)} : elle n'est plus modifiable.`
                : review
                  ? `Publication au plus tard le ${dateFr(volunteer.window.deadlineAt)}.`
                  : `Délai dépassé le ${dateFr(volunteer.window.deadlineAt)} : plus aucune évaluation possible.`}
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

type Mode = "individual" | "collective";

interface Prepared {
  ids: number[];
  scopeLabel: string;
  excludedNames: string[];
  scores: ReviewDraft["scores"];
  comment: string;
}

const fullName = (v: FeedbackVolunteer) => `${v.first_name} ${v.last_name}`.trim();

interface CollectiveProps {
  eventName: string;
  candidates: FeedbackVolunteer[];
  excludedInfo: { alreadyReviewed: number; self: number; closed: number };
  scopeLabel: string;
  prepared: Prepared | null;
  draftsReady: (ids: number[]) => FeedbackVolunteer[];
  batch: { done: number; total: number; failed: string[] } | null;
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
function CollectivePanel({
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

/** Libellé du groupe (récapitulatif) : événement complet, mission ou créneau. */
function scopeOf(filters: BoardFilters, task: MissionOption | null): string {
  if (!task) return "tout l'événement";
  const slot = task.slots.find((sl) => sl.slotId === filters.slotId);
  return slot ? `${task.taskName}, créneau ${formatMissionWhen(slot.start, slot.end)}` : `mission ${task.taskName}`;
}

/**
 * Évaluation des bénévoles d'un événement (recette UX 3) : choix de l'événement, filtres par
 * mission, créneau et état, progression, saisie INDIVIDUELLE de chaque bénévole sur un même écran
 * (aucune note commune), enregistrement carte par carte ou des évaluations prêtes. Droits,
 * fenêtre, révélation différée et doublons : décidés par l'API à chaque enregistrement.
 */
export default function FeedbackPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const id = Number(eventId);
  const navigate = useNavigate();
  const { data, isLoading, isError } = useFeedbackOrganizator(id);
  const events = useNotifications();
  const save = useSaveVolunteerReview(id);
  const [filters, setFilters] = useState<BoardFilters>({ taskId: null, slotId: null, status: "all" });
  const [drafts, setDrafts] = useState<Record<number, ReviewDraft>>({});
  const [results, setResults] = useState<Record<number, { ok?: string; error?: string }>>({});
  const [savingIds, setSavingIds] = useState<number[]>([]);
  const [announce, setAnnounce] = useState("");
  const [mode, setMode] = useState<Mode>("individual");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [batch, setBatch] = useState<{ done: number; total: number; failed: string[] } | null>(null);
  const [running, setRunning] = useState(false);
  // Remonte le formulaire collectif (sélection et notes communes) après un lot terminé
  const [collectiveKey, setCollectiveKey] = useState(0);
  const queryClient = useQueryClient();

  const volunteers = useMemo(() => data?.volunteers ?? [], [data]);
  const visible = useMemo(() => filterVolunteers(volunteers, filters), [volunteers, filters]);
  const options = useMemo(() => missionOptions(volunteers), [volunteers]);
  const draftOf = (v: FeedbackVolunteer) => drafts[v.id] ?? savedDraft(v);
  const isDirty = (v: FeedbackVolunteer) => drafts[v.id] !== undefined && draftDirty(drafts[v.id], v.review);
  const dirtyCount = volunteers.filter(isDirty).length;
  const ready = visible.filter((v) => (v.canSubmit || v.canEdit) && isDirty(v) && draftComplete(draftOf(v)));
  useLeaveWarning(dirtyCount > 0);

  if (isLoading) return <div className="p-8 text-center text-ink-muted">Chargement...</div>;

  if (isError || !data) {
    return (
      <ErrorPage
        title="Accès refusé"
        message="Cet événement n'existe pas ou ne vous appartient pas."
        icon="🔒"
        fallbackTo="/notifications"
        fallbackLabel="Retour aux évaluations"
      />
    );
  }

  const progress = boardProgress(volunteers);
  const selectedTask = options.find((o) => o.taskId === filters.taskId) ?? null;
  const scope = { taskId: filters.taskId, slotId: filters.slotId };
  const candidates = collectiveCandidates(volunteers, scope);
  // Récapitulatif collectif ouvert : le groupe ne change plus sous les yeux de l'utilisateur
  const groupLocked = mode === "collective" && prepared !== null;

  /** Enregistre un bénévole ; vrai si l'API a accepté. Les autres cartes ne sont pas touchées. */
  const saveOne = async (v: FeedbackVolunteer): Promise<boolean> => {
    const draft = draftOf(v);
    if (!draftComplete(draft)) return false;
    setSavingIds((ids) => [...ids, v.id]);
    setResults((r) => ({ ...r, [v.id]: {} }));
    try {
      const saved = await save.mutateAsync({
        userId: v.id,
        payload: { ...(draft.scores as VolunteerCriteria), comment: draft.comment.trim() || undefined },
        existing: v.review ? { id: v.review.id, version: v.review.version } : undefined,
      });
      const ok = saved.status === "published" ? "Évaluation enregistrée et publiée." : "Évaluation enregistrée.";
      setResults((r) => ({ ...r, [v.id]: { ok } }));
      setDrafts((d) => {
        const rest = { ...d };
        delete rest[v.id];
        return rest;
      });
      setAnnounce(`${v.first_name} ${v.last_name} : ${ok}`);
      return true;
    } catch (e) {
      const error = getApiErrorMessage(e, "L'évaluation n'a pas pu être enregistrée.");
      setResults((r) => ({ ...r, [v.id]: { error } }));
      setAnnounce(`${v.first_name} ${v.last_name} : ${error}`);
      return false;
    } finally {
      setSavingIds((ids) => ids.filter((x) => x !== v.id));
    }
  };

  const nextAfter = (v: FeedbackVolunteer) => {
    const index = visible.findIndex((x) => x.id === v.id);
    return visible.slice(index + 1).find((x) => x.canSubmit || x.canEdit) ?? null;
  };

  const saveAndMaybeNext = async (v: FeedbackVolunteer, next: boolean) => {
    const target = next ? nextAfter(v) : null;
    const ok = await saveOne(v);
    if (ok && target) {
      const heading = document.querySelector<HTMLElement>(`[data-review-card="${target.id}"]`);
      heading?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      heading?.focus({ preventScroll: true });
    }
  };

  const saveReady = async () => {
    let ok = 0;
    for (const v of ready) if (await saveOne(v)) ok++;
    const failed = ready.length - ok;
    setAnnounce(
      failed === 0
        ? `${ok} évaluation${ok > 1 ? "s" : ""} enregistrée${ok > 1 ? "s" : ""}.`
        : `${ok} enregistrée${ok > 1 ? "s" : ""}, ${failed} en erreur : voir les cartes concernées.`,
    );
  };

  /**
   * Enregistrement d'un lot : un appel par bénévole (POST, jamais de mise à jour d'un avis
   * existant), sans relecture entre deux appels ; sur 429, attente demandée par l'API (en-tête
   * Retry-After) puis un seul nouvel essai. Les listes sont relues une fois à la fin.
   */
  const persist = async (v: FeedbackVolunteer): Promise<string | null> => {
    const draft = draftOf(v);
    const payload = { ...(draft.scores as VolunteerCriteria), comment: draft.comment.trim() || undefined };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await FeedbackOrganizatorApi.createReview(id, v.id, payload);
        setDrafts((d) => {
          const rest = { ...d };
          delete rest[v.id];
          return rest;
        });
        return null;
      } catch (e) {
        if (getApiErrorStatus(e) === 429 && attempt === 0) {
          const header = isAxiosError(e) ? e.response?.headers?.["retry-after"] : undefined;
          await new Promise((resolve) => setTimeout(resolve, retryAfterMs(header)));
          continue;
        }
        return getApiErrorMessage(e, "L'évaluation n'a pas pu être enregistrée.");
      }
    }
    return "Trop de demandes : réessayez dans une minute.";
  };

  const refreshAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["feedback", id] }),
      queryClient.invalidateQueries({ queryKey: ["feedback", "notifications"] }),
    ]);

  /** Bénévoles du récapitulatif encore à enregistrer (données à jour : aucun doublon à la reprise). */
  const preparedReady = (ids: number[]) => volunteers.filter((v) => ids.includes(v.id) && v.canSubmit && draftComplete(draftOf(v)));

  const confirmCollective = async () => {
    if (!prepared || running) return;
    const list = preparedReady(prepared.ids);
    setRunning(true);
    setBatch({ done: 0, total: list.length, failed: [] });
    const failed: string[] = [];
    let done = 0;
    for (const v of list) {
      const error = await persist(v);
      if (error) {
        failed.push(`${fullName(v)} (${error})`);
        setResults((r) => ({ ...r, [v.id]: { error } }));
      } else done++;
      setBatch({ done, total: list.length, failed: [...failed] });
    }
    await refreshAll();
    setRunning(false);
    setAnnounce(
      failed.length === 0
        ? `${done} évaluation${done > 1 ? "s" : ""} enregistrée${done > 1 ? "s" : ""}.`
        : `${done} enregistrée${done > 1 ? "s" : ""}, ${failed.length} en erreur.`,
    );
  };

  const applyCollective = (p: Prepared) => {
    setDrafts((d) => {
      const next = { ...d };
      for (const vid of p.ids) next[vid] = { scores: { ...p.scores }, comment: p.comment };
      return next;
    });
    setBatch(null);
    setPrepared(p);
  };

  const leaveRecap = () => {
    // Les évaluations préparées non enregistrées sont abandonnées (aucune sauvegarde implicite)
    if (prepared)
      setDrafts((d) => {
        const rest = { ...d };
        for (const vid of prepared.ids) delete rest[vid];
        return rest;
      });
    if (batch && !running) setCollectiveKey((k) => k + 1);
    setPrepared(null);
    setBatch(null);
  };

  const personalize = (vid: number) => {
    setMode("individual");
    setFilters((f) => ({ ...f, status: "todo" }));
    setTimeout(() => {
      const heading = document.querySelector<HTMLElement>(`[data-review-card="${vid}"]`);
      heading?.scrollIntoView({ block: "start" });
      heading?.focus({ preventScroll: true });
    }, 0);
  };

  const changeEvent = (value: string) => {
    if (!value || Number(value) === id) return;
    if (dirtyCount > 0 && !window.confirm("Des évaluations ne sont pas enregistrées. Changer d'événement quand même ?")) return;
    setDrafts({});
    setResults({});
    setPrepared(null);
    setBatch(null);
    setFilters({ taskId: null, slotId: null, status: "all" });
    navigate(`/feedback/${value}`);
  };

  const eventOptions = events.data ?? [];

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-gray-50">
      <PageHeader
        title={data.event.name}
        subtitle="Évaluation des bénévoles"
        maxWidth="max-w-7xl"
        backButton={{ fallbackTo: "/notifications", label: "Retour aux évaluations" }}
      />
      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-xs text-sky-800">
          Une évaluation par bénévole pour l’événement, quel que soit le nombre de missions. Chaque bénévole est noté
          individuellement. L'évaluation reste confidentielle jusqu’à ce que le bénévole ait déposé la sienne, ou jusqu’à
          la fin du délai de 30 jours. Elle n’a aucun effet sur le karma ni sur les badges.
        </div>

        <div role="group" aria-label="Mode d'évaluation" className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-white p-1" data-cy="review-mode">
          {(
            [
              ["individual", "Évaluation individuelle", "Notes et commentaire par bénévole"],
              ["collective", "Évaluation collective", "Notes communes pour un groupe"],
            ] as const
          ).map(([value, label, hint]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              disabled={running}
              onClick={() => setMode(value)}
              className={`rounded-xl px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                mode === value ? "bg-brand-600 text-white" : "text-ink hover:bg-surface-muted"
              }`}
            >
              <span className="block text-sm font-semibold">{label}</span>
              <span className={`block text-xs ${mode === value ? "text-white/90" : "text-ink-muted"}`}>{hint}</span>
            </button>
          ))}
        </div>

        <section aria-label="Choix et filtres" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
          {eventOptions.length > 1 && (
            <div>
              <label htmlFor="review-event" className="block text-sm font-medium text-ink mb-1">
                Événement
              </label>
              <select id="review-event" className={selectClasses} value={id} onChange={(e) => changeEvent(e.target.value)}>
                {!eventOptions.some((e) => e.eventId === id) && <option value={id}>{data.event.name}</option>}
                {eventOptions.map((e) => (
                  <option key={e.eventId} value={e.eventId}>
                    {e.eventName}
                    {e.feedbackMissing > 0 ? ` (${e.feedbackMissing} à évaluer)` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="review-task" className="block text-sm font-medium text-ink mb-1">
                Mission
              </label>
              <select
                id="review-task"
                className={selectClasses}
                value={filters.taskId ?? ""}
                disabled={groupLocked}
                onChange={(e) => setFilters((f) => ({ ...f, taskId: e.target.value ? Number(e.target.value) : null, slotId: null }))}
                data-cy="review-filter-task"
              >
                <option value="">Toutes les missions</option>
                {options.map((o) => (
                  <option key={o.taskId} value={o.taskId}>
                    {o.taskName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="review-slot" className="block text-sm font-medium text-ink mb-1">
                Créneau
              </label>
              <select
                id="review-slot"
                className={selectClasses}
                value={filters.slotId ?? ""}
                disabled={!selectedTask || selectedTask.slots.length === 0 || groupLocked}
                onChange={(e) => setFilters((f) => ({ ...f, slotId: e.target.value ? Number(e.target.value) : null }))}
              >
                <option value="">{selectedTask ? "Tous les créneaux" : "Choisir d'abord une mission"}</option>
                {selectedTask?.slots.map((s) => (
                  <option key={s.slotId} value={s.slotId}>
                    {formatMissionWhen(s.start, s.end)}
                  </option>
                ))}
              </select>
            </div>
            <div className={mode === "collective" ? "hidden" : undefined}>
              <label htmlFor="review-status" className="block text-sm font-medium text-ink mb-1">
                État
              </label>
              <select
                id="review-status"
                className={selectClasses}
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as BoardStatusFilter }))}
                data-cy="review-filter-status"
              >
                <option value="all">Tous</option>
                <option value="todo">À évaluer</option>
                <option value="saved">Enregistrées, modifiables</option>
                <option value="closed">Publiées ou closes</option>
              </select>
            </div>
          </div>

          {progress.total > 0 && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <label htmlFor="review-progress" className="font-medium text-ink" data-cy="review-progress">
                  {progress.done} / {progress.total} bénévole{progress.total > 1 ? "s" : ""} évalué{progress.done > 1 ? "s" : ""}
                </label>
                <span className="text-ink-muted">
                  {progress.todo > 0 ? `${progress.todo} restant${progress.todo > 1 ? "s" : ""} à évaluer` : "Aucune évaluation restant à effectuer"}
                </span>
              </div>
              <progress id="review-progress" className="progress progress-success mt-1 w-full" value={progress.done} max={progress.total} />
            </div>
          )}
        </section>

        <p role="status" aria-live="polite" className="sr-only">
          {announce}
        </p>

        {mode === "collective" && (
          <CollectivePanel
            key={`${collectiveKey}-${filters.taskId ?? 0}-${filters.slotId ?? 0}`}
            eventName={data.event.name}
            candidates={candidates}
            excludedInfo={collectiveExcluded(volunteers, scope)}
            scopeLabel={scopeOf(filters, selectedTask)}
            prepared={prepared}
            draftsReady={preparedReady}
            batch={batch}
            running={running}
            onApply={applyCollective}
            onBack={leaveRecap}
            onPersonalize={personalize}
            onConfirm={() => void confirmCollective()}
          />
        )}

        {mode === "individual" && ready.length > 1 && (
          <div className="sticky top-16 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5">
            <p className="text-sm text-ink">
              {ready.length} évaluations complètes ne sont pas encore enregistrées.
            </p>
            <Button size="sm" loading={savingIds.length > 0} onClick={saveReady} data-cy="review-save-ready">
              Enregistrer ces {ready.length} évaluations
            </Button>
          </div>
        )}

        {mode === "collective" ? null : volunteers.length === 0 ? (
          <p className="text-sm text-ink-muted text-center py-8">Aucune participation validée à évaluer pour cet événement.</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-ink-muted text-center py-8">Aucun bénévole ne correspond à ces filtres.</p>
        ) : (
          <div className="space-y-4">
            {visible.map((volunteer) => (
              <VolunteerReviewCard
                key={volunteer.id}
                volunteer={volunteer}
                draft={draftOf(volunteer)}
                dirty={isDirty(volunteer)}
                saving={savingIds.includes(volunteer.id)}
                result={results[volunteer.id]}
                hasNext={nextAfter(volunteer) !== null}
                onChange={(draft) => setDrafts((d) => ({ ...d, [volunteer.id]: draft }))}
                onSave={(next) => void saveAndMaybeNext(volunteer, next)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
