import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Flag, Gavel, Send } from "lucide-react";
import PageHeader from "../../components/Header";
import ReportModal from "../../components/chat/ReportModal";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import UiEmptyState from "../../components/ui/EmptyState";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import { buttonClasses } from "../../components/ui/button.styles";
import { ChatApi } from "../../services/api/Chat.api";
import { useInvalidateModeration, useMyChatReports, useMyDecisions } from "../../services/hooks/use-chat.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { MyDecision, MyReport } from "../../interfaces/Chat";
import { dateTimeLabel } from "../../utils/chat";
import {
  authorRoleLabel,
  canContestDecision,
  CONTEST_ROOM_ID,
  exclusionStateLabel,
  moderationErrorText,
  moderationKindLabel,
  moderationKindTone,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  reportReasonLabel,
  reportStatusTone,
} from "../../utils/chat-moderation";

type Tab = "decisions" | "reports";

const positiveInt = (value: string | null): number | null => {
  const n = Number(value);
  return value && Number.isInteger(n) && n > 0 ? n : null;
};

/** Fait défiler l'élément ciblé par un lien de notification (une seule fois, quand il est affiché). */
function useScrollTo(id: string | null, ready: boolean) {
  useEffect(() => {
    if (!id || !ready) return;
    document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [id, ready]);
}

const DecisionCard = ({ decision, highlighted, onContest }: { decision: MyDecision; highlighted: boolean; onContest: () => void }) => {
  const exclusion = exclusionStateLabel(decision);
  return (
    <li id={`decision-${decision.id}`} className={`rounded-2xl ${highlighted ? "ring-2 ring-brand-500" : ""}`}>
      <Card className="flex flex-col gap-2">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone={moderationKindTone(decision.kind)}>{moderationKindLabel(decision.kind)}</Badge>
          {exclusion && <Badge tone={decision.exclusionActive ? "danger" : "neutral"}>{exclusion}</Badge>}
          <time dateTime={decision.createdAt} className="text-xs text-ink-subtle">
            {dateTimeLabel(decision.createdAt)}
          </time>
        </p>
        <p className="text-sm text-ink">
          Événement : <span className="font-medium">{decision.event.name ?? "Événement"}</span>
          <span className="text-ink-muted"> · décision de {authorRoleLabel(decision.actorRole)}</span>
        </p>
        <p className="whitespace-pre-wrap break-words text-sm text-ink-muted [overflow-wrap:anywhere]">Motif : {decision.reason}</p>
        <div className="flex flex-wrap items-center gap-2">
          {canContestDecision(decision) && (
            <Button size="sm" variant="secondary" icon={<Gavel className="h-3.5 w-3.5" />} onClick={onContest}>
              Contester
            </Button>
          )}
          {decision.contestReportId !== null && (
            <Link
              to={`/moderation?tab=signalements&report=${decision.contestReportId}`}
              className={buttonClasses({ variant: "ghost", size: "sm" })}
            >
              Contestation en cours : voir le suivi
            </Link>
          )}
        </div>
      </Card>
    </li>
  );
};

const ReportCard = ({ report, highlighted, onEscalate }: { report: MyReport; highlighted: boolean; onEscalate: () => void }) => (
  <li id={`report-${report.id}`} className={`rounded-2xl ${highlighted ? "ring-2 ring-brand-500" : ""}`}>
    <Card className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={reportStatusTone(report.status)}>{REPORT_STATUS_LABELS[report.status]}</Badge>
        <Badge tone="neutral">{REPORT_TARGET_LABELS[report.targetType]}</Badge>
        <time dateTime={report.createdAt} className="text-xs text-ink-subtle">
          {dateTimeLabel(report.createdAt)}
        </time>
      </p>
      <p className="text-sm text-ink">
        {reportReasonLabel(report.reason)}
        <span className="text-ink-muted"> · {report.event.name ?? "Événement"}</span>
      </p>
      <p className="text-xs text-ink-muted">
        {report.route === "admin" ? "Examiné par l'administration" : "Examiné par l'équipe de l'événement"}
        {report.decidedAt && ` · décidé le ${dateTimeLabel(report.decidedAt)}`}
      </p>
      {report.decisionNote && (
        <p className="whitespace-pre-wrap break-words text-sm text-ink-muted [overflow-wrap:anywhere]">Décision : {report.decisionNote}</p>
      )}
      {report.canEscalate && (
        <div>
          <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" />} onClick={onEscalate}>
            Transmettre à l'administration
          </Button>
          <p className="mt-1 text-xs text-ink-subtle">Sans décision de l'équipe depuis plus de 72 h, vous pouvez saisir l'administration.</p>
        </div>
      )}
    </Card>
  </li>
);

/**
 * Modération et signalements du compte connecté (lots 7h-7i) : décisions prises à son sujet
 * (avec contestation) et signalements qu'il a déposés. Accessible sans accès au salon.
 */
const ModerationPage = () => {
  const [params] = useSearchParams();
  const decisionParam = positiveInt(params.get("decision"));
  const reportParam = positiveInt(params.get("report"));
  const [tab, setTab] = useState<Tab>(params.get("tab") === "signalements" || reportParam ? "reports" : "decisions");
  const [contest, setContest] = useState<MyDecision | null>(null);
  const [escalating, setEscalating] = useState<MyReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const invalidate = useInvalidateModeration();
  const decisions = useMyDecisions();
  const reports = useMyChatReports();
  const decisionItems = decisions.data?.pages.flatMap((p) => p.items) ?? [];
  const reportItems = reports.data?.pages.flatMap((p) => p.items) ?? [];

  useScrollTo(tab === "decisions" && decisionParam ? `decision-${decisionParam}` : null, !decisions.isLoading);
  useScrollTo(tab === "reports" && reportParam ? `report-${reportParam}` : null, !reports.isLoading);

  const escalate = async () => {
    if (!escalating) return;
    setBusy(true);
    setError("");
    try {
      await ChatApi.escalateMine(escalating.id);
      invalidate();
      setNotice("Votre signalement a été transmis à l'administration.");
    } catch (cause) {
      setError(moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "La transmission a échoué."));
    } finally {
      setBusy(false);
      setEscalating(null);
    }
  };

  const current = tab === "decisions" ? decisions : reports;

  return (
    <>
      <PageHeader
        title="Modération et signalements"
        subtitle="Décisions qui vous concernent et signalements que vous avez déposés"
        maxWidth="max-w-3xl"
        backButton={{ fallbackTo: "/mes-conversations", label: "Mes conversations" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          <FilterChips
            label="Afficher"
            value={tab}
            onChange={setTab}
            options={[
              { value: "decisions", label: "Décisions me concernant" },
              { value: "reports", label: "Mes signalements" },
            ]}
          />
          {notice && <Alert tone="success">{notice}</Alert>}
          {error && <Alert>{error}</Alert>}

          {current.isLoading ? (
            <LoadingState label="Chargement…" className="py-10" />
          ) : current.isError ? (
            <Alert>
              {getApiErrorMessage(current.error, "Impossible de charger cette liste.")}{" "}
              <button type="button" className="font-medium underline" onClick={() => void current.refetch()}>
                Réessayer
              </button>
            </Alert>
          ) : tab === "decisions" ? (
            decisionItems.length === 0 ? (
              <UiEmptyState
                icon={<Gavel className="h-6 w-6" />}
                title="Aucune décision"
                description="Les retraits de contenu, avertissements et exclusions qui vous concernent apparaîtront ici avec leur motif."
              />
            ) : (
              <ul className="flex flex-col gap-3" aria-label="Décisions me concernant">
                {decisionItems.map((decision) => (
                  <DecisionCard key={decision.id} decision={decision} highlighted={decision.id === decisionParam} onContest={() => setContest(decision)} />
                ))}
              </ul>
            )
          ) : reportItems.length === 0 ? (
            <UiEmptyState
              icon={<Flag className="h-6 w-6" />}
              title="Aucun signalement"
              description="Les signalements que vous déposez depuis une conversation apparaîtront ici avec leur état et la décision."
            />
          ) : (
            <ul className="flex flex-col gap-3" aria-label="Mes signalements">
              {reportItems.map((report) => (
                <ReportCard key={report.id} report={report} highlighted={report.id === reportParam} onEscalate={() => setEscalating(report)} />
              ))}
            </ul>
          )}

          {current.hasNextPage && (
            <div className="flex justify-center">
              <Button variant="secondary" loading={current.isFetchingNextPage} onClick={() => void current.fetchNextPage()}>
                Afficher plus
              </Button>
            </div>
          )}
        </div>
      </div>

      {contest && (
        <ReportModal
          target={{ roomId: CONTEST_ROOM_ID, targetType: "moderation", moderationId: contest.id }}
          title="Contester cette décision"
          subtitle={moderationKindLabel(contest.kind)}
          onClose={() => setContest(null)}
        />
      )}
      <ConfirmDialog
        isOpen={escalating !== null}
        title="Transmettre à l'administration ?"
        message="Votre signalement sera examiné par l'administration."
        confirmLabel="Transmettre"
        loading={busy}
        onConfirm={() => void escalate()}
        onCancel={() => setEscalating(null)}
      />
    </>
  );
};

export default ModerationPage;
