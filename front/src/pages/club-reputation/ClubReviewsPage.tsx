import { useState } from "react";
import { Flag, MessageSquareReply, MessageSquareText, Pencil, ShieldCheck } from "lucide-react";
import OrganizationReviewCard from "../../components/club/OrganizationReviewCard";
import { NOT_REVIEWED } from "../../components/club/ClubReputationSection";
import { ReportModal, ResponseModal } from "../../components/engagement/ReviewModals";
import ReviewScores, { ORGANIZATION_CRITERIA } from "../../components/engagement/ReviewScores";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import UiEmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import type { OrganizationModeration, PublicOrganizationReview } from "../../interfaces/Engagement";
import { useClubModeration, useClubReviews } from "../../services/hooks/use-organization-reputation.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatScore, REPORT_REASONS, REPORT_STATUS_LABELS } from "../../utils/engagement";
import { useReputationClub } from "./reputation-context";

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const reasonLabel = (value: string) => REPORT_REASONS.find((r) => r.value === value)?.label ?? value;

type Dialog =
  | { kind: "respond"; reviewId: number; current: { body: string; version: number } | null }
  | { kind: "report"; reviewId: number }
  | null;

/**
 * Avis publiés reçus par l'association (équipe) : réponse unique modifiable, contestation, suivi
 * des contestations et des décisions de modération. Aucun auteur, aucun avis avant révélation.
 */
export default function ClubReviewsPage() {
  const club = useReputationClub();
  const list = useClubReviews(club.id);
  const reportsList = useClubModeration(club.id, "reports");
  const decisionsList = useClubModeration(club.id, "decisions");
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  if (list.isPending || reportsList.isPending || decisionsList.isPending) return <LoadingState label="Chargement des avis…" />;
  const error =
    (list.isError && !list.data ? list.error : null) ??
    (reportsList.isError && !reportsList.data ? reportsList.error : null) ??
    (decisionsList.isError && !decisionsList.data ? decisionsList.error : null);
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger les avis de l'association.")}</Alert>;

  const pages = list.data!.pages;
  const summary = pages[0].summary;
  const items = pages.flatMap((p) => p.items);
  const reports = reportsList.data!.pages.flatMap((p) => p.reports);
  const decisions = decisionsList.data!.pages.flatMap((p) => p.decisions);

  return (
    <div className="space-y-8">
      <Card elevated as="section" aria-label="Synthèse des avis" className="space-y-3">
        <h2 className="font-semibold text-ink">Synthèse</h2>
        <p className="text-sm text-ink-muted">
          Note globale : <span className="font-semibold text-ink">{formatScore(summary.overall, NOT_REVIEWED)}</span>
          {" · "}
          {summary.count.toLocaleString("fr-FR")} avis publié{summary.count > 1 ? "s" : ""}
        </p>
        <ReviewScores criteria={ORGANIZATION_CRITERIA} values={summary.criteria} emptyLabel={NOT_REVIEWED} />
        <p className="text-xs text-ink-subtle">
          Un avis n'apparaît qu'une fois révélé (les deux parties ont évalué, ou le délai est écoulé). Seuls les avis
          publiés comptent dans les moyennes ; aucun avis ne peut être supprimé par l'association.
        </p>
      </Card>

      <section aria-label="Avis reçus">
        <SectionHeader
          as="h2"
          title="Avis reçus"
          description="Vous pouvez répondre une fois à chaque avis (réponse modifiable) ou le contester auprès de la modération."
          className="mb-4"
        />
        {items.length === 0 ? (
          <UiEmptyState
            icon={<MessageSquareText className="w-8 h-8" />}
            title="Aucun avis publié"
            description="Les bénévoles peuvent évaluer l'association après un événement réalisé où leur participation a été validée."
          />
        ) : (
          <>
            <ul className="space-y-3">
              {items.map((r) => (
                <ReviewItem key={r.id} review={r} reports={reports} onDialog={setDialog} />
              ))}
            </ul>
            {list.hasNextPage && (
              <div className="flex justify-center mt-4">
                <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                  Afficher plus d'avis
                </Button>
              </div>
            )}
            {list.isFetchNextPageError && (
              <Alert className="mt-3">{getApiErrorMessage(list.error, "Chargement impossible.")}</Alert>
            )}
          </>
        )}
      </section>

      <ModerationFollowUp
        reports={reports}
        decisions={decisions}
        more={
          <>
            {reportsList.hasNextPage && (
              <Button variant="secondary" size="sm" loading={reportsList.isFetchingNextPage} onClick={() => reportsList.fetchNextPage()}>
                Plus de contestations
              </Button>
            )}
            {decisionsList.hasNextPage && (
              <Button variant="secondary" size="sm" loading={decisionsList.isFetchingNextPage} onClick={() => decisionsList.fetchNextPage()}>
                Plus de décisions
              </Button>
            )}
          </>
        }
      />

      {dialog?.kind === "respond" && (
        <ResponseModal
          reviewId={dialog.reviewId}
          current={dialog.current}
          onClose={close}
          visibilityNote="Votre réponse est publique : elle apparaît sous l'avis, sur la fiche de l'association."
        />
      )}
      {dialog?.kind === "report" && <ReportModal target={{ reviewId: dialog.reviewId }} onClose={close} />}
    </div>
  );
}

function ReviewItem({
  review,
  reports,
  onDialog,
}: {
  review: PublicOrganizationReview;
  reports: OrganizationModeration["reports"];
  onDialog: (d: Dialog) => void;
}) {
  const response = review.response && "body" in review.response ? review.response : null;
  const open = reports.filter((r) => r.reviewId === review.id && r.status === "open");
  const mineOpen = open.some((r) => r.mine);
  return (
    <OrganizationReviewCard
      review={review}
      teamNotes={
        open.length > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Flag className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
            Contestation en cours d'examen par la modération.
          </p>
        )
      }
      actions={
        <>
          {review.canRespond && (
            <Button
              size="sm"
              variant={response ? "secondary" : "primary"}
              onClick={() =>
                onDialog({
                  kind: "respond",
                  reviewId: review.id,
                  current: response ? { body: response.body, version: response.version } : null,
                })
              }
            >
              {response ? (
                <Pencil className="w-4 h-4" aria-hidden="true" />
              ) : (
                <MessageSquareReply className="w-4 h-4" aria-hidden="true" />
              )}
              {response ? "Modifier la réponse" : "Répondre"}
            </Button>
          )}
          {!mineOpen && (
            <Button size="sm" variant="ghost" onClick={() => onDialog({ kind: "report", reviewId: review.id })}>
              <Flag className="w-4 h-4" aria-hidden="true" />
              Contester
            </Button>
          )}
        </>
      }
    />
  );
}

/** Contestations de l'équipe et décisions sur ses réponses (ni signalant, ni modérateur). */
function ModerationFollowUp({
  reports,
  decisions,
  more,
}: Pick<OrganizationModeration, "reports" | "decisions"> & { more: React.ReactNode }) {
  return (
    <section aria-label="Suivi de modération">
      <SectionHeader
        as="h2"
        title="Suivi de modération"
        description="Contestations déposées par l'équipe et décisions concernant vos réponses."
        className="mb-4"
      />
      {reports.length === 0 && decisions.length === 0 ? (
        <p className="text-sm text-ink-subtle">Aucune contestation ni décision de modération.</p>
      ) : (
        <ul className="space-y-2">
          {reports.map((r) => (
            <Card as="li" key={`r${r.id}`} className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-medium text-ink">Avis contesté</p>
                <Badge tone={r.status === "open" ? "warning" : r.status === "upheld" ? "brand" : "neutral"}>
                  {REPORT_STATUS_LABELS[r.status] ?? r.status}
                </Badge>
              </div>
              <p className="text-xs text-ink-subtle">
                {dateFr(r.createdAt)} · {reasonLabel(r.reason)} · {r.mine ? "par vous" : "par un membre de l'équipe"}
              </p>
              {r.explanation && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{r.explanation}</p>}
              {r.decisionNote && (
                <p className="text-sm text-ink-muted whitespace-pre-line break-words">
                  <span className="font-medium text-ink">Décision{r.decidedAt ? ` du ${dateFr(r.decidedAt)}` : ""} :</span>{" "}
                  {r.decisionNote}
                </p>
              )}
            </Card>
          ))}
          {decisions.map((d) => (
            <Card as="li" key={`d${d.id}`} className="space-y-1">
              <p className="flex items-center gap-1.5 font-medium text-ink">
                <ShieldCheck className="w-4 h-4 text-brand-600" aria-hidden="true" />
                {d.action === "hide" ? "Réponse masquée par la modération" : "Réponse rétablie par la modération"}
              </p>
              <p className="text-xs text-ink-subtle">{dateFr(d.createdAt)}</p>
              <p className="text-sm text-ink-muted whitespace-pre-line break-words">{d.reason}</p>
            </Card>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-center gap-2 mt-3">{more}</div>
    </section>
  );
}
