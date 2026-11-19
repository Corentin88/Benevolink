import { useId, useState } from "react";
import { EyeOff, Flag, FolderOpen, RotateCcw, ShieldCheck } from "lucide-react";
import ReasonDialog from "../../../components/admin/ReasonDialog";
import ReviewScores, { ORGANIZATION_CRITERIA, VOLUNTEER_CRITERIA } from "../../../components/engagement/ReviewScores";
import Alert from "../../../components/ui/Alert";
import Badge, { type BadgeTone } from "../../../components/ui/Badge";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import UiEmptyState from "../../../components/ui/EmptyState";
import FilterChips from "../../../components/ui/FilterChips";
import LoadingState from "../../../components/ui/LoadingState";
import Modal from "../../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../../components/ui/ModalSections";
import SectionHeader from "../../../components/ui/SectionHeader";
import { AdminReputationApi, type AdminReport, type ReportStatus } from "../../../services/api/AdminReputation.api";
import {
  useAdminMutation,
  useAdminReports,
  useAdminReviewFile,
  useOpenReportCount,
} from "../../../services/hooks/use-admin-reputation.service";
import { getApiErrorMessage } from "../../../services/utils/api-error";
import { REPORT_REASONS, REPORT_STATUS_LABELS, REVIEW_STATUS_LABELS } from "../../../utils/engagement";

const dateFr = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const reasonLabel = (v: string) => REPORT_REASONS.find((r) => r.value === v)?.label ?? v;
const STATUS_TONE: Record<ReportStatus, BadgeTone> = { open: "warning", rejected: "neutral", upheld: "brand" };
const DIRECTION_LABEL = {
  volunteer_review: "Évaluation d'un bénévole par une association",
  organization_review: "Avis d'un bénévole sur une association",
} as const;
const ACTION_LABEL: Record<string, string> = {
  hide: "Masqué",
  restore: "Rétabli",
  report_rejected: "Signalement rejeté",
  report_upheld: "Signalement retenu",
};

type StatusFilter = ReportStatus | "all";
type TargetFilter = "any" | "review" | "response";

/**
 * Modération des évaluations (administration) : dossiers en attente, filtres par état et type,
 * dossier complet, décisions motivées. Aucune note n'est modifiable ; une contestation ne masque
 * rien tant qu'un administrateur ne l'a pas retenue.
 */
export default function ReviewModerationPage() {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [target, setTarget] = useState<TargetFilter>("any");
  const [open, setOpen] = useState<AdminReport | null>(null);
  const counter = useOpenReportCount();
  const list = useAdminReports({ status, target: target === "any" ? undefined : target });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="max-w-4xl">
      <SectionHeader
        title="Modération des évaluations"
        description="Contestations d'évaluations et signalements de réponses. Chaque décision exige un motif et reste dans l'historique."
      />

      <div className="grid gap-3 sm:grid-cols-3 mb-5">
        <Card elevated>
          <p className="text-sm text-ink-muted">Dossiers en attente</p>
          <p className="text-3xl font-bold text-ink tabular-nums">{counter.data?.open ?? "—"}</p>
        </Card>
        <Card>
          <p className="text-sm text-ink-muted">Contestations d'évaluations</p>
          <p className="text-2xl font-semibold text-ink tabular-nums">{counter.data?.reviews ?? "—"}</p>
        </Card>
        <Card>
          <p className="text-sm text-ink-muted">Signalements de réponses</p>
          <p className="text-2xl font-semibold text-ink tabular-nums">{counter.data?.responses ?? "—"}</p>
        </Card>
      </div>

      <div className="flex flex-col gap-2 mb-4">
        <FilterChips
          label="Filtrer par état"
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: "En attente" },
            { value: "upheld", label: "Retenus" },
            { value: "rejected", label: "Rejetés" },
            { value: "all", label: "Tous" },
          ]}
        />
        <FilterChips
          label="Filtrer par type"
          value={target}
          onChange={setTarget}
          options={[
            { value: "any", label: "Tous les types" },
            { value: "review", label: "Contestations" },
            { value: "response", label: "Réponses signalées" },
          ]}
        />
      </div>

      {list.isPending ? (
        <LoadingState label="Chargement des dossiers…" />
      ) : list.isError && !list.data ? (
        <Alert>{getApiErrorMessage(list.error, "Impossible de charger les dossiers.")}</Alert>
      ) : items.length === 0 ? (
        <UiEmptyState
          icon={<ShieldCheck className="w-8 h-8" />}
          title={status === "open" ? "Aucun dossier en attente" : "Aucun dossier"}
          description="Les contestations et signalements déposés par les parties apparaîtront ici."
        />
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((r) => (
              <Card as="li" key={r.id} className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
                    <Flag className="w-4 h-4 text-amber-700" aria-hidden="true" />
                    {r.responseId ? "Réponse signalée" : "Évaluation contestée"}
                    <Badge tone={STATUS_TONE[r.status]}>{REPORT_STATUS_LABELS[r.status]}</Badge>
                  </p>
                  <p className="text-xs text-ink-subtle break-words">
                    {dateFr(r.createdAt)} · {reasonLabel(r.reason)} · {r.review.event.name ?? "Événement"}
                    {r.review.organization && ` · ${r.review.organization.name}`}
                  </p>
                  {r.explanation && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{r.explanation}</p>}
                  {r.decisionNote && (
                    <p className="text-sm text-ink-muted break-words">
                      <span className="font-medium text-ink">Décision :</span> {r.decisionNote}
                    </p>
                  )}
                </div>
                <Button size="sm" variant="secondary" onClick={() => setOpen(r)} icon={<FolderOpen className="w-4 h-4" aria-hidden="true" />}>
                  Ouvrir le dossier
                </Button>
              </Card>
            ))}
          </ul>
          {list.hasNextPage && (
            <div className="flex justify-center mt-4">
              <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                Afficher plus
              </Button>
            </div>
          )}
        </>
      )}

      {open && <ReviewFileModal reviewId={open.reviewId} onClose={() => setOpen(null)} />}
    </div>
  );
}

type Pending =
  | { kind: "decide"; reportId: number; decision: "reject" | "uphold"; target: "review" | "response" }
  | { kind: "moderate"; target: { reviewId: number } | { responseId: number }; action: "hide" | "restore" }
  | null;

/** Dossier complet d'une évaluation et actions de modération motivées. */
function ReviewFileModal({ reviewId, onClose }: { reviewId: number; onClose: () => void }) {
  const titleId = useId();
  const file = useAdminReviewFile(reviewId);
  const [pending, setPending] = useState<Pending>(null);
  const decide = useAdminMutation((v: { reportId: number; decision: "reject" | "uphold"; note: string }) =>
    AdminReputationApi.decide(v.reportId, { decision: v.decision, note: v.note }),
  );
  const moderate = useAdminMutation(
    (v: { target: { reviewId: number } | { responseId: number }; action: "hide" | "restore"; reason: string }) =>
      AdminReputationApi.moderate(v.target, { action: v.action, reason: v.reason }),
  );
  const busy = decide.isPending || moderate.isPending;
  const error = decide.error ?? moderate.error;

  const confirm = (reason: string) => {
    if (!pending) return;
    const done = { onSuccess: () => setPending(null) };
    if (pending.kind === "decide") decide.mutate({ reportId: pending.reportId, decision: pending.decision, note: reason }, done);
    else moderate.mutate({ target: pending.target, action: pending.action, reason }, done);
  };

  const f = file.data;
  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush dismissible={!busy}>
      <div className="flex flex-col max-h-[90vh]">
        <ModalHeader titleId={titleId} title="Dossier de modération" subtitle={f ? DIRECTION_LABEL[f.direction] : undefined} onClose={onClose} />
        <ModalBody className="space-y-5">
          {file.isPending ? (
            <LoadingState label="Chargement du dossier…" />
          ) : file.isError || !f ? (
            <Alert>{getApiErrorMessage(file.error, "Impossible de charger ce dossier.")}</Alert>
          ) : (
            <>
              <section aria-label="Évaluation" className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={f.status === "hidden" ? "danger" : f.status === "published" ? "brand" : "neutral"}>
                    {REVIEW_STATUS_LABELS[f.status]}
                  </Badge>
                  <span className="text-xs text-ink-subtle break-words">
                    {f.event.name} · {f.organization?.name} · auteur : {f.author?.name ?? "Compte supprimé"}
                    {f.volunteer && ` · bénévole : ${f.volunteer.name}`}
                  </span>
                </div>
                <ReviewScores
                  criteria={f.direction === "volunteer_review" ? VOLUNTEER_CRITERIA : ORGANIZATION_CRITERIA}
                  values={f.criteria}
                />
                {f.comment && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{f.comment}</p>}
                <p className="text-xs text-ink-subtle">
                  Déposée le {dateFr(f.submittedAt)}
                  {f.publishedAt && ` · publiée le ${dateFr(f.publishedAt)}`}
                  {f.revisions.length > 1 && ` · ${f.revisions.length} versions avant révélation`}. Les notes ne sont jamais modifiables.
                </p>
                {(f.status === "published" || f.status === "hidden") && (
                  <Button
                    size="sm"
                    variant={f.status === "hidden" ? "secondary" : "danger-soft"}
                    icon={f.status === "hidden" ? <RotateCcw className="w-4 h-4" aria-hidden="true" /> : <EyeOff className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setPending({ kind: "moderate", target: { reviewId: f.id }, action: f.status === "hidden" ? "restore" : "hide" })}
                  >
                    {f.status === "hidden" ? "Rétablir l'évaluation" : "Masquer l'évaluation"}
                  </Button>
                )}
              </section>

              {f.response && (
                <section aria-label="Réponse" className="rounded-xl border border-line p-3 space-y-2">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    Réponse de {f.response.author?.name ?? "Compte supprimé"}
                    {f.response.hiddenAt && <Badge tone="danger">Masquée</Badge>}
                  </p>
                  <p className="text-sm text-ink-muted whitespace-pre-line break-words">{f.response.body}</p>
                  <Button
                    size="sm"
                    variant={f.response.hiddenAt ? "secondary" : "danger-soft"}
                    onClick={() =>
                      setPending({ kind: "moderate", target: { responseId: f.response!.id }, action: f.response!.hiddenAt ? "restore" : "hide" })
                    }
                  >
                    {f.response.hiddenAt ? "Rétablir la réponse" : "Masquer la réponse"}
                  </Button>
                </section>
              )}

              <section aria-label="Signalements" className="space-y-2">
                <h3 className="text-sm font-semibold text-ink">Signalements et contestations</h3>
                {f.reports.length === 0 && <p className="text-sm text-ink-subtle">Aucun.</p>}
                <ul className="space-y-2">
                  {f.reports.map((p) => (
                    <li key={p.id} className="rounded-xl bg-surface-muted p-3 space-y-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm text-ink">
                        {p.responseId ? "Réponse signalée" : "Évaluation contestée"} · {reasonLabel(p.reason)}
                        <Badge tone={STATUS_TONE[p.status]}>{REPORT_STATUS_LABELS[p.status]}</Badge>
                      </p>
                      <p className="text-xs text-ink-subtle">
                        {dateFr(p.createdAt)} · par {p.reporter?.name ?? "Compte supprimé"}
                        {p.decidedBy && ` · décidé par ${p.decidedBy.name}`}
                      </p>
                      {p.explanation && <p className="text-sm text-ink-muted whitespace-pre-line break-words">{p.explanation}</p>}
                      {p.decisionNote && <p className="text-sm text-ink-muted break-words">Motif : {p.decisionNote}</p>}
                      {p.status === "open" && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setPending({ kind: "decide", reportId: p.id, decision: "reject", target: p.responseId ? "response" : "review" })}
                          >
                            Rejeter
                          </Button>
                          <Button
                            size="sm"
                            variant="danger-soft"
                            onClick={() => setPending({ kind: "decide", reportId: p.id, decision: "uphold", target: p.responseId ? "response" : "review" })}
                          >
                            Retenir et masquer
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              <section aria-label="Historique des décisions" className="space-y-2">
                <h3 className="text-sm font-semibold text-ink">Historique des décisions</h3>
                {f.moderation.length === 0 ? (
                  <p className="text-sm text-ink-subtle">Aucune décision.</p>
                ) : (
                  <ol className="space-y-1 text-sm">
                    {f.moderation.map((m) => (
                      <li key={m.id} className="text-ink-muted break-words">
                        <span className="font-medium text-ink">{ACTION_LABEL[m.action] ?? m.action}</span>
                        {m.responseId ? " (réponse)" : " (évaluation)"} · {dateFr(m.createdAt)} · {m.actor?.name ?? "—"} : {m.reason}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy} fullWidth>
            Fermer
          </Button>
        </ModalFooter>
      </div>

      {pending && (
        <ReasonDialog
          title={
            pending.kind === "decide"
              ? pending.decision === "uphold"
                ? "Retenir le signalement"
                : "Rejeter le signalement"
              : pending.action === "hide"
                ? "Masquer le contenu"
                : "Rétablir le contenu"
          }
          message={
            pending.kind === "decide"
              ? pending.decision === "uphold"
                ? `Le contenu visé (${pending.target === "review" ? "évaluation" : "réponse"}) sera masqué et retiré des moyennes. Les parties sont informées.`
                : "Le contenu reste visible. Le signalant est informé de la décision."
              : pending.action === "hide"
                ? "Le contenu ne sera plus visible ; une évaluation masquée sort des moyennes. À utiliser notamment pour des données personnelles."
                : "Le contenu redevient visible et compte de nouveau dans les moyennes."
          }
          confirmLabel="Confirmer"
          tone={pending.kind === "decide" && pending.decision === "reject" ? "primary" : "danger"}
          loading={busy}
          error={error ? getApiErrorMessage(error) : null}
          onConfirm={confirm}
          onClose={() => setPending(null)}
        />
      )}
    </Modal>
  );
}
