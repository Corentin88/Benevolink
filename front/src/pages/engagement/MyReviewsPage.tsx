import { useState } from "react";
import { Link } from "react-router";
import { Clock, Flag, MessageSquareReply, MessageSquareText, PencilLine, ShieldCheck, Star } from "lucide-react";
import { OrganizationReviewModal, ReportModal, ResponseModal } from "../../components/engagement/ReviewModals";
import ReviewScores, { ORGANIZATION_CRITERIA, VOLUNTEER_CRITERIA } from "../../components/engagement/ReviewScores";
import Alert from "../../components/ui/Alert";
import Badge, { type BadgeTone } from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import UiEmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import type { MyReport, ReviewWindowItem } from "../../interfaces/Engagement";
import type { ReviewResponse, ReviewStatus } from "../../interfaces/Feedback";
import {
  useModerationDecisions,
  useMyReports,
  useMyReviews,
} from "../../services/hooks/use-engagement.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import {
  formatScore,
  REPORT_REASONS,
  REPORT_STATUS_LABELS,
  REVIEW_STATUS_LABELS,
  reviewsToDo,
} from "../../utils/engagement";

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

const STATUS_TONES: Record<ReviewStatus, BadgeTone> = {
  pending: "info",
  published: "brand",
  hidden: "danger",
  invalidated: "neutral",
};

type Dialog =
  | { kind: "review"; item: ReviewWindowItem }
  | { kind: "respond"; reviewId: number; current: { body: string; version: number } | null }
  | { kind: "report"; target: { reviewId: number } | { responseId: number } };

const fullResponse = (r: ReviewResponse | { hidden: true } | null): ReviewResponse | null =>
  r && "id" in r ? r : null;

/** Décisions de modération sur un contenu du compte, chargées à la demande (sans modérateur). */
function ModerationHistory({ reviewId }: { reviewId: number }) {
  const [open, setOpen] = useState(false);
  const { data, isPending, error } = useModerationDecisions(open ? reviewId : null);
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
        {open ? "Masquer les décisions de modération" : "Décisions de modération"}
      </button>
      {open &&
        (isPending ? (
          <p className="text-xs text-ink-subtle mt-1">Chargement…</p>
        ) : error ? (
          <p className="text-xs text-red-700 mt-1">{getApiErrorMessage(error)}</p>
        ) : data!.length === 0 ? (
          <p className="text-xs text-ink-subtle mt-1">Aucune décision.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {data!.map((d, i) => (
              <li key={i} className="text-xs text-ink-muted">
                {dateFr(d.createdAt)} · {d.target === "review" ? "Évaluation" : "Réponse"}{" "}
                {d.action === "hide" ? "masquée" : "rétablie"} — {d.reason}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

/** Mon avis sur l'association : état, notes, réponse de l'association. */
function GivenBlock({
  item,
  now,
  openReport,
  onDialog,
}: {
  item: ReviewWindowItem;
  /** Heure de chargement de la page (rendu pur) */
  now: number;
  openReport: (reviewId: number, responseId: number | null) => boolean;
  onDialog: (d: Dialog) => void;
}) {
  const g = item.given;
  const expired = new Date(item.deadlineAt).getTime() <= now;
  if (!g)
    return (
      <div>
        {item.canSubmit ? (
          <>
            <p className="text-sm text-ink-muted mb-2">À déposer avant le {dateFr(item.deadlineAt)}.</p>
            <Button size="sm" variant="primary" icon={<Star className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => onDialog({ kind: "review", item })}>
              Évaluer l'association
            </Button>
          </>
        ) : (
          <p className="text-sm text-ink-subtle">
            {!item.eligible
              ? "Participation non retenue : aucune évaluation possible."
              : expired
                ? "Délai d'évaluation dépassé."
                : "Vous gérez cette association : vous ne pouvez pas l'évaluer."}
          </p>
        )}
      </div>
    );
  const response = fullResponse(g.response);
  return (
    <div className="space-y-2">
      <Badge tone={STATUS_TONES[g.status]} dot>
        {REVIEW_STATUS_LABELS[g.status]}
      </Badge>
      {g.status === "pending" && (
        <p className="text-xs text-ink-subtle">
          Révélé quand l'association aura déposé son avis, ou le {dateFr(g.deadlineAt)} au plus tard.
        </p>
      )}
      <ReviewScores criteria={ORGANIZATION_CRITERIA} values={g.criteria} />
      {g.comment && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{g.comment}</p>}
      {item.canEdit && (
        <Button size="sm" variant="secondary" icon={<PencilLine className="w-3.5 h-3.5" aria-hidden="true" />} onClick={() => onDialog({ kind: "review", item })}>
          Modifier
        </Button>
      )}
      {g.response && "hidden" in g.response && g.response.hidden && !response && (
        <p className="text-xs text-ink-subtle">La réponse de l'association a été masquée par la modération.</p>
      )}
      {response && (
        <div className="rounded-xl bg-surface-muted p-3">
          <p className="text-xs font-medium text-ink mb-1">Réponse de l'association</p>
          <p className="text-sm text-ink-muted whitespace-pre-line break-words">{response.body}</p>
          {openReport(g.id, response.id) ? (
            <p className="text-xs text-ink-subtle mt-2">Signalement en cours d'examen.</p>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="mt-1"
              icon={<Flag className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => onDialog({ kind: "report", target: { responseId: response.id } })}
            >
              Signaler la réponse
            </Button>
          )}
        </div>
      )}
      {(g.status === "published" || g.status === "hidden") && <ModerationHistory reviewId={g.id} />}
    </div>
  );
}

/** Avis reçu de l'association : contenu seulement une fois publié (jamais avant). */
function ReceivedBlock({
  item,
  openReport,
  onDialog,
}: {
  item: ReviewWindowItem;
  openReport: (reviewId: number, responseId: number | null) => boolean;
  onDialog: (d: Dialog) => void;
}) {
  const r = item.received;
  if (!r)
    return (
      <p className="flex items-start gap-1.5 text-sm text-ink-subtle">
        <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        {item.eligible
          ? `Rien à afficher pour l'instant. Une évaluation de l'association est publiée quand les deux avis sont déposés, ou au plus tard le ${dateFr(item.deadlineAt)}.`
          : "Aucune évaluation publiée pour cette participation."}
      </p>
    );
  if (r.status === "hidden")
    return (
      <div>
        <Badge tone="danger" dot>
          {REVIEW_STATUS_LABELS.hidden}
        </Badge>
      </div>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="brand" dot>
          Publiée le {dateFr(r.publishedAt)}
        </Badge>
        <span className="text-sm font-semibold text-ink">{formatScore(r.overall)}</span>
      </div>
      <ReviewScores criteria={VOLUNTEER_CRITERIA} values={r.criteria} />
      {r.comment && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{r.comment}</p>}
      {r.response && (
        <div className="rounded-xl bg-surface-muted p-3">
          <p className="text-xs font-medium text-ink mb-1">
            Ma réponse{r.response.hidden && " · masquée par la modération"}
          </p>
          <p className="text-sm text-ink-muted whitespace-pre-line break-words">{r.response.body}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!r.response?.hidden && (
          <Button
            size="sm"
            variant="secondary"
            icon={<MessageSquareReply className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() =>
              onDialog({
                kind: "respond",
                reviewId: r.id,
                current: r.response ? { body: r.response.body, version: r.response.version } : null,
              })
            }
          >
            {r.response ? "Modifier ma réponse" : "Répondre"}
          </Button>
        )}
        {openReport(r.id, null) ? (
          <span className="text-xs text-ink-subtle self-center">Contestation en cours d'examen.</span>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            icon={<Flag className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => onDialog({ kind: "report", target: { reviewId: r.id } })}
          >
            Contester
          </Button>
        )}
      </div>
      {r.response && <ModerationHistory reviewId={r.id} />}
    </div>
  );
}

function ReportsSection({ reports, items }: { reports: MyReport[]; items: ReviewWindowItem[] }) {
  const contextOf = (reviewId: number) =>
    items.find((i) => i.given?.id === reviewId || i.received?.id === reviewId) ?? null;
  return (
    <section aria-label="Mes signalements">
      <SectionHeader
        as="h2"
        title="Mes signalements et contestations"
        description="Suivi des demandes adressées à la modération."
        className="mb-4"
      />
      {reports.length === 0 ? (
        <p className="text-sm text-ink-muted">Aucun signalement déposé.</p>
      ) : (
        <ul className="space-y-2">
          {reports.map((rep) => {
            const ctx = contextOf(rep.reviewId);
            const reason = REPORT_REASONS.find((r) => r.value === rep.reason)?.label ?? rep.reason;
            const tone: BadgeTone = rep.status === "open" ? "warning" : rep.status === "upheld" ? "brand" : "neutral";
            return (
              <Card as="li" key={rep.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-ink">{rep.responseId ? "Réponse signalée" : "Évaluation contestée"}</p>
                  <Badge tone={tone} dot>
                    {REPORT_STATUS_LABELS[rep.status]}
                  </Badge>
                </div>
                <p className="text-xs text-ink-subtle mt-0.5 break-words">
                  {dateFr(rep.createdAt)} · {reason}
                  {ctx && <> · {ctx.event.name}</>}
                </p>
                {rep.decisionNote && (
                  <p className="text-sm text-ink-muted mt-2">
                    <span className="font-medium text-ink">Décision{rep.decidedAt && ` du ${dateFr(rep.decidedAt)}`} : </span>
                    {rep.decisionNote}
                  </p>
                )}
              </Card>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Mes évaluations : à faire, données et reçues par participation, signalements. */
export default function MyReviewsPage() {
  const reviews = useMyReviews();
  const reports = useMyReports();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [now] = useState(() => Date.now());

  if (reviews.isPending || reports.isPending) return <LoadingState label="Chargement de vos évaluations…" />;
  const error = reviews.error ?? reports.error;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger vos évaluations.")}</Alert>;

  const items = reviews.data!.pages.flatMap((p) => p.items);
  const summary = reviews.data!.pages[0].summary;
  const todo = reviewsToDo(items);
  const openReport = (reviewId: number, responseId: number | null) =>
    reports.data!.some((r) => r.status === "open" && r.reviewId === reviewId && r.responseId === responseId);
  const close = () => setDialog(null);

  return (
    <div className="space-y-8">
      <Card className="bg-brand-50/60">
        <h2 className="font-semibold text-ink mb-1">Comment fonctionnent les évaluations</h2>
        <ul className="list-disc pl-5 text-sm text-ink-muted space-y-1">
          <li>
            Après chaque participation validée, vous et l'association disposez de 30 jours pour vous évaluer
            mutuellement.
          </li>
          <li>
            Les avis restent confidentiels jusqu'à ce que les deux soient déposés, ou jusqu'à la fin du délai.
            Avant cela, vous pouvez modifier le vôtre.
          </li>
          <li>Une fois publiée, vous pouvez répondre à l'évaluation reçue ou la contester.</li>
          <li>Les évaluations n'ont aucun effet automatique sur votre karma ni sur vos badges.</li>
        </ul>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card elevated>
          <p className="text-sm font-medium text-ink-muted">Ma note moyenne reçue</p>
          <p className="mt-1 text-2xl font-bold text-ink">{formatScore(summary.overall)}</p>
          <p className="text-xs text-ink-subtle mb-3">
            {summary.count === 0
              ? "Aucune évaluation publiée pour l'instant."
              : `${summary.count} évaluation${summary.count > 1 ? "s" : ""} publiée${summary.count > 1 ? "s" : ""}`}
          </p>
          {summary.count > 0 && <ReviewScores criteria={VOLUNTEER_CRITERIA} values={summary.criteria} />}
        </Card>
        <Card elevated>
          <p className="text-sm font-medium text-ink-muted">Évaluations à faire</p>
          <p className="mt-1 text-2xl font-bold text-ink tabular-nums">{todo.length}</p>
          <p className="text-xs text-ink-subtle">
            {todo.length === 0 ? "Vous êtes à jour." : "Associations à évaluer avant la fin de leur délai."}
          </p>
        </Card>
      </div>

      <section aria-label="Évaluations par participation">
        <SectionHeader as="h2" title="Par participation" className="mb-4" />
        {items.length === 0 ? (
          <UiEmptyState
            icon={<MessageSquareText className="w-8 h-8" />}
            title="Pas encore d'évaluation"
            description="Après votre première participation validée à un événement terminé, vous pourrez évaluer l'association et recevoir son avis."
            action={{ label: "Trouver une mission", to: "/" }}
          />
        ) : (
          <>
            <ul className="space-y-3">
              {items.map((item) => (
                <Card as="li" key={item.windowId} elevated>
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
                    <div className="min-w-0">
                      <Link
                        to={`/event/${item.event.id}`}
                        className="font-semibold text-ink hover:underline break-words rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        {item.event.name}
                      </Link>
                      <p className="text-xs text-ink-subtle break-words">
                        {item.organization.name}
                        {item.event.end && <> · terminé le {dateFr(item.event.end)}</>}
                      </p>
                    </div>
                    {item.canSubmit && (
                      <Badge tone="warning" dot>
                        À évaluer
                      </Badge>
                    )}
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <h3 className="text-sm font-semibold text-ink mb-2">Mon avis sur l'association</h3>
                      <GivenBlock item={item} now={now} openReport={openReport} onDialog={setDialog} />
                    </div>
                    <div className="md:border-l md:border-line md:pl-4">
                      <h3 className="text-sm font-semibold text-ink mb-2">Évaluation reçue</h3>
                      <ReceivedBlock item={item} openReport={openReport} onDialog={setDialog} />
                    </div>
                  </div>
                </Card>
              ))}
            </ul>
            {reviews.hasNextPage && (
              <div className="flex justify-center mt-4">
                <Button variant="secondary" loading={reviews.isFetchingNextPage} onClick={() => reviews.fetchNextPage()}>
                  Afficher plus
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <ReportsSection reports={reports.data!} items={items} />

      {dialog?.kind === "review" && <OrganizationReviewModal item={dialog.item} onClose={close} />}
      {dialog?.kind === "respond" && <ResponseModal reviewId={dialog.reviewId} current={dialog.current} onClose={close} />}
      {dialog?.kind === "report" && <ReportModal target={dialog.target} onClose={close} />}
    </div>
  );
}
