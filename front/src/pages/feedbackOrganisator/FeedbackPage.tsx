import { useState } from "react";
import { useParams } from "react-router";
import type {
  FeedbackVolunteer,
  VolunteerCriteria,
} from "../../interfaces/Feedback";
import {
  useFeedbackOrganizator,
  useSaveVolunteerReview,
} from "../../services/hooks/use-feedback_organizator.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import ErrorPage from "../../components/error/erreur403";
import PageHeader from "../../components/Header";
import Badge, { type BadgeTone } from "../../components/ui/Badge";
import Button from "../../components/ui/Button";

const CRITERIA: { key: keyof VolunteerCriteria; label: string }[] = [
  { key: "punctuality", label: "Ponctualité" },
  { key: "communication", label: "Communication" },
  { key: "commitment", label: "Engagement" },
];
const COMMENT_MAX = 1000;

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

function statusOf(v: FeedbackVolunteer): { label: string; tone: BadgeTone } {
  if (!v.window.eligible) return { label: "Participation non retenue", tone: "neutral" };
  const s = v.review?.status;
  if (s === "published") return { label: "Publiée", tone: "brand" };
  if (s === "hidden") return { label: "Masquée par la modération", tone: "danger" };
  if (s === "pending") return { label: "En attente de révélation", tone: "info" };
  if (!v.canSubmit) return { label: "Délai dépassé", tone: "neutral" };
  return { label: "À évaluer", tone: "warning" };
}

/** Note de 1 à 5 sous forme de boutons (accessibles au clavier). */
function ScoreInput({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number | undefined;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-gray-700">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            disabled={disabled}
            onClick={() => onChange(n)}
            className={`w-8 h-8 rounded-lg text-sm font-medium border transition ${
              value !== undefined && n <= value
                ? "bg-brand-600 text-white border-brand-600"
                : "bg-white text-gray-500 border-gray-200 hover:border-brand-400"
            } disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

function VolunteerReviewCard({
  eventId,
  volunteer,
  onSaved,
}: {
  eventId: number;
  volunteer: FeedbackVolunteer;
  onSaved: (message: string) => void;
}) {
  const review = volunteer.review;
  const [scores, setScores] = useState<Partial<VolunteerCriteria>>(review?.criteria ?? {});
  const [comment, setComment] = useState(review?.comment ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = useSaveVolunteerReview(eventId);
  const editable = volunteer.canSubmit || volunteer.canEdit;
  const complete = CRITERIA.every((c) => scores[c.key] !== undefined);
  const status = statusOf(volunteer);

  const submit = () => {
    if (!complete) return;
    setError(null);
    save.mutate(
      {
        userId: volunteer.id,
        payload: { ...(scores as VolunteerCriteria), comment: comment.trim() || undefined },
        existing: review ? { id: review.id, version: review.version } : undefined,
      },
      {
        onSuccess: (saved) =>
          onSaved(
            saved.status === "published"
              ? "Évaluation enregistrée et publiée ✓"
              : "Évaluation enregistrée ✓",
          ),
        onError: (e) => setError(getApiErrorMessage(e)),
      },
    );
  };

  return (
    <article className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5 mb-4">
      <header className="flex items-start gap-3 mb-4">
        {volunteer.profil_picture ? (
          <img
            src={volunteer.profil_picture}
            alt=""
            className="w-10 h-10 rounded-full object-cover shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center text-sm font-semibold shrink-0">
            {volunteer.first_name.charAt(0)}
            {volunteer.last_name.charAt(0)}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 truncate">
            {volunteer.first_name} {volunteer.last_name}
          </p>
          {volunteer.tasks.length > 0 && (
            <p className="text-xs text-gray-500 truncate">{volunteer.tasks.join(" · ")}</p>
          )}
        </div>
        <Badge tone={status.tone} dot>
          {status.label}
        </Badge>
      </header>

      <div className="space-y-2">
        {CRITERIA.map((c) => (
          <ScoreInput
            key={c.key}
            label={c.label}
            value={scores[c.key]}
            disabled={!editable || save.isPending}
            onChange={(n) => setScores((prev) => ({ ...prev, [c.key]: n }))}
          />
        ))}
      </div>

      <label className="block mt-4">
        <span className="sr-only">Commentaire (facultatif)</span>
        <textarea
          rows={3}
          maxLength={COMMENT_MAX}
          disabled={!editable || save.isPending}
          placeholder="Commentaire facultatif…"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="w-full px-3 py-2.5 text-sm text-gray-800 border border-gray-200 rounded-xl resize-none focus:outline-none focus:border-gray-400 placeholder:text-gray-300 disabled:bg-gray-50"
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
        <p className="text-xs text-gray-400">
          {editable
            ? `Modifiable jusqu’à la révélation, au plus tard le ${dateFr(volunteer.window.deadlineAt)}`
            : review?.publishedAt
              ? `Publiée le ${dateFr(review.publishedAt)}`
              : `Délai : ${dateFr(volunteer.window.deadlineAt)}`}
        </p>
        <span className="text-xs text-gray-400">
          {comment.length} / {COMMENT_MAX}
        </span>
      </div>

      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}

      {editable && (
        <Button
          className="mt-3"
          fullWidth
          disabled={!complete}
          loading={save.isPending}
          onClick={submit}
        >
          {review ? "Enregistrer les modifications" : "Enregistrer l’évaluation"}
        </Button>
      )}
    </article>
  );
}

export default function FeedbackPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const id = Number(eventId);
  const { data, isLoading, isError } = useFeedbackOrganizator(id);
  const [toast, setToast] = useState<string | null>(null);

  if (isLoading)
    return <div className="p-8 text-center text-gray-400">Chargement...</div>;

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

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };
  const done = data.volunteers.filter((v) => v.review).length;

  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader
        title={data.event.name}
        subtitle={`${done} / ${data.volunteers.length} bénévole${data.volunteers.length > 1 ? "s" : ""} évalué${done > 1 ? "s" : ""}`}
        maxWidth="max-w-7xl"
        backButton={{
          fallbackTo: "/notifications",
          label: "Retour aux évaluations",
        }}
      />
      <main className="max-w-2xl mx-auto px-4 py-4">
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 mb-4 text-xs text-sky-800">
          Une évaluation par bénévole pour l’événement, quel que soit le nombre de missions.
          Elle reste confidentielle jusqu’à ce que le bénévole ait déposé la sienne, ou jusqu’à
          la fin du délai de 30 jours. Elle n’a aucun effet sur le karma ni sur les badges.
        </div>

        {data.volunteers.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-8">
            Aucune participation validée à évaluer pour cet événement.
          </p>
        ) : (
          data.volunteers.map((volunteer) => (
            <VolunteerReviewCard
              key={`${volunteer.id}-${volunteer.review?.version ?? 0}`}
              eventId={id}
              volunteer={volunteer}
              onSaved={showToast}
            />
          ))
        )}
      </main>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
