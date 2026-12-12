import { useId, useState } from "react";
import { Download, Flag, FolderOpen, ShieldCheck } from "lucide-react";
import Alert from "../../../components/ui/Alert";
import Badge from "../../../components/ui/Badge";
import Button from "../../../components/ui/Button";
import Card from "../../../components/ui/Card";
import ConfirmDialog from "../../../components/ui/ConfirmDialog";
import UiEmptyState from "../../../components/ui/EmptyState";
import FilterChips from "../../../components/ui/FilterChips";
import LoadingState from "../../../components/ui/LoadingState";
import Modal from "../../../components/ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../../../components/ui/ModalSections";
import SectionHeader from "../../../components/ui/SectionHeader";
import PaginationButtons from "../components/shared/Paginationbuttons";
import { ChatAdminApi, type AdminReportFilter } from "../../../services/api/ChatAdmin.api";
import {
  useAdminChatDecision,
  useAdminChatReport,
  useAdminChatReports,
  useChatReportSummary,
} from "../../../services/hooks/use-chat-admin.service";
import { getApiErrorCode, getApiErrorMessage } from "../../../services/utils/api-error";
import type { AdminEvidence, AdminReport } from "../../../interfaces/Chat";
import { dateTimeLabel, displayName, roleLabel } from "../../../utils/chat";
import { formatSize } from "../../../utils/chat-files";
import {
  ADMIN_ACTION_LABELS,
  authorRoleLabel,
  availableAdminActions,
  decisionMeasures,
  isValidNote,
  moderationErrorText,
  moderationKindLabel,
  needsSuspendConfirmation,
  NOTE_MAX,
  REASON_MIN,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  reportReasonLabel,
  reportStatusTone,
  ROUTE_REASON_LABELS,
  toggleMeasure,
  type AdminActionKey,
} from "../../../utils/chat-moderation";

const PAGE_SIZE = 20;

/** Signalements du chat d'événement (lot 7i) : liste filtrée, dossier détaillé, décision motivée. */
export default function ChatReportsAdminPage() {
  const [status, setStatus] = useState<AdminReportFilter>("open");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const summary = useChatReportSummary();
  const list = useAdminChatReports({ status, page, pageSize: PAGE_SIZE });
  const items = list.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="max-w-4xl">
      <SectionHeader
        title="Signalements du chat"
        description="Signalements transmis à l'administration. Chaque consultation de dossier et chaque décision sont journalisées."
      />
      <Card elevated className="mb-5 sm:max-w-xs">
        <p className="text-sm text-ink-muted">Dossiers en attente</p>
        <p className="text-3xl font-bold text-ink tabular-nums">{summary.data?.open ?? "—"}</p>
      </Card>

      <div className="mb-4">
        <FilterChips
          label="Filtrer par état"
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          options={[
            { value: "open", label: "En attente" },
            { value: "upheld", label: "Retenus" },
            { value: "rejected", label: "Rejetés" },
            { value: "all", label: "Tous" },
          ]}
        />
      </div>

      {list.isPending ? (
        <LoadingState label="Chargement des dossiers…" />
      ) : list.isError && !list.data ? (
        <Alert>{getApiErrorMessage(list.error, "Impossible de charger les dossiers.")}</Alert>
      ) : items.length === 0 ? (
        <UiEmptyState
          icon={<ShieldCheck className="h-8 w-8" />}
          title={status === "open" ? "Aucun dossier en attente" : "Aucun dossier"}
          description="Les signalements transmis à l'administration apparaîtront ici."
        />
      ) : (
        <>
          <ul className="space-y-2" aria-label="Signalements du chat">
            {items.map((row) => (
              <Card as="li" key={row.id} className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
                    <Flag className="h-4 w-4 text-amber-700" aria-hidden="true" />
                    {REPORT_TARGET_LABELS[row.targetType]}
                    <Badge tone={reportStatusTone(row.status)}>{REPORT_STATUS_LABELS[row.status]}</Badge>
                  </p>
                  <p className="break-words text-xs text-ink-subtle">
                    {dateTimeLabel(row.createdAt)} · {reportReasonLabel(row.reason)} · {row.event.name ?? `Événement n° ${row.event.id}`}
                  </p>
                  <p className="text-xs text-ink-muted">{ROUTE_REASON_LABELS[row.routeReason]}</p>
                </div>
                <Button size="sm" variant="secondary" icon={<FolderOpen className="h-4 w-4" aria-hidden="true" />} onClick={() => setOpenId(row.id)}>
                  Ouvrir le dossier
                </Button>
              </Card>
            ))}
          </ul>
          <PaginationButtons page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}

      {openId !== null && <ReportFileModal id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="space-y-2">
    <h3 className="text-sm font-semibold text-ink">{title}</h3>
    {children}
  </section>
);

const EvidenceItem = ({ reportId, evidence }: { reportId: number; evidence: AdminEvidence }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const download = async () => {
    if (!evidence.attachment) return;
    setBusy(true);
    setError("");
    try {
      await ChatAdminApi.downloadEvidence(reportId, evidence.id, evidence.attachment.name);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Le fichier n'a pas pu être téléchargé."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-1 rounded-xl bg-surface-muted p-3">
      <p className="text-xs text-ink-subtle">
        {evidence.kind === "attachment" ? "Fichier" : "Message"} · {dateTimeLabel(evidence.createdAt)} · de{" "}
        {evidence.author ? displayName(evidence.author) : "compte supprimé"}
        {evidence.authorRole && ` (${roleLabel(evidence.authorRole)})`}
      </p>
      {evidence.title && <p className="text-sm font-semibold text-ink">{evidence.title}</p>}
      {evidence.body && <p className="whitespace-pre-wrap break-words text-sm text-ink [overflow-wrap:anywhere]">{evidence.body}</p>}
      {evidence.attachment && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 break-all text-ink">
            {evidence.attachment.name} · {formatSize(evidence.attachment.size)}
          </span>
          <Button size="sm" variant="secondary" loading={busy} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void download()} aria-label={`Télécharger la preuve ${evidence.attachment.name}`}>
            Télécharger
          </Button>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
    </li>
  );
};

function DecisionForm({ report }: { report: AdminReport }) {
  const noteId = useId();
  const decide = useAdminChatDecision();
  const allowed = availableAdminActions(report.actions);
  const [decision, setDecision] = useState<"upheld" | "rejected">("upheld");
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<Partial<Record<AdminActionKey, boolean>>>({});
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const measures = decisionMeasures(decision, chosen, allowed);

  const send = () => {
    setConfirmSuspend(false);
    decide.mutate({ id: report.id, body: { decision, note: note.trim(), ...measures } });
  };
  const submit = () => (needsSuspendConfirmation(measures) ? setConfirmSuspend(true) : send());
  const error = decide.error
    ? moderationErrorText(getApiErrorCode(decide.error), getApiErrorMessage(decide.error, ""), "La décision n'a pas pu être enregistrée.")
    : null;

  return (
    <Section title="Décision">
      <div className="space-y-3 rounded-xl border border-line p-3">
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-ink">Issue du dossier</legend>
          <div className="flex flex-wrap gap-4">
            {(["upheld", "rejected"] as const).map((value) => (
              <label key={value} className="flex items-center gap-2 text-sm text-ink">
                <input type="radio" name={`decision-${report.id}`} checked={decision === value} onChange={() => setDecision(value)} className="h-4 w-4 accent-brand-600" />
                {value === "upheld" ? "Retenir le signalement" : "Rejeter le signalement"}
              </label>
            ))}
          </div>
        </fieldset>
        {decision === "upheld" && allowed.length > 0 && (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 text-sm font-medium text-ink">Mesures</legend>
            {allowed.map((key) => (
              <label key={key} className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={!!chosen[key]}
                  onChange={(event) => setChosen((current) => toggleMeasure(current, key, event.target.checked))}
                  className="h-4 w-4 accent-brand-600"
                />
                {ADMIN_ACTION_LABELS[key]}
              </label>
            ))}
          </fieldset>
        )}
        <div>
          <label htmlFor={noteId} className="mb-1 block text-sm font-medium text-ink">
            Note de décision (obligatoire)
          </label>
          <textarea
            id={noteId}
            value={note}
            rows={3}
            maxLength={NOTE_MAX}
            onChange={(event) => setNote(event.target.value)}
            className="w-full resize-y rounded-xl border border-line-strong bg-surface p-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          <p className="mt-1 text-xs text-ink-subtle">
            Visible du déclarant et conservée au journal ({REASON_MIN} à {NOTE_MAX} caractères).
          </p>
        </div>
        {error && <Alert>{error}</Alert>}
        <Button loading={decide.isPending} disabled={!isValidNote(note)} onClick={submit}>
          Enregistrer la décision
        </Button>
      </div>
      <ConfirmDialog
        isOpen={confirmSuspend}
        title="Suspendre ce compte ?"
        message="Le compte sera déconnecté immédiatement et ne pourra plus se connecter tant que la suspension n'est pas levée. Cette mesure est journalisée."
        confirmLabel="Suspendre le compte"
        tone="danger"
        loading={decide.isPending}
        onConfirm={send}
        onCancel={() => setConfirmSuspend(false)}
      />
    </Section>
  );
}

function ReportFileModal({ id, onClose }: { id: number; onClose: () => void }) {
  const titleId = useId();
  const file = useAdminChatReport(id);
  const r = file.data;

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="xl" flush>
      <div className="flex max-h-[90vh] flex-col">
        <ModalHeader titleId={titleId} title={`Dossier n° ${id}`} subtitle={r ? REPORT_TARGET_LABELS[r.targetType] : undefined} onClose={onClose} />
        <ModalBody className="space-y-5">
          {file.isPending ? (
            <LoadingState label="Chargement du dossier…" />
          ) : file.isError || !r ? (
            <Alert>{getApiErrorMessage(file.error, "Impossible de charger ce dossier.")}</Alert>
          ) : (
            <>
              <Section title="Signalement">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={reportStatusTone(r.status)}>{REPORT_STATUS_LABELS[r.status]}</Badge>
                  <span className="text-sm text-ink">{reportReasonLabel(r.reason)}</span>
                </div>
                <p className="text-xs text-ink-subtle">
                  Déposé le {dateTimeLabel(r.createdAt)} · {ROUTE_REASON_LABELS[r.routeReason]} · {r.event.name ?? `événement n° ${r.event.id}`}
                </p>
                {r.details && <p className="whitespace-pre-wrap break-words text-sm text-ink-muted [overflow-wrap:anywhere]">« {r.details} »</p>}
                {r.decisionNote && (
                  <p className="break-words text-sm text-ink-muted">
                    <span className="font-medium text-ink">Décision :</span> {r.decisionNote}
                    {r.decidedAt && ` (${dateTimeLabel(r.decidedAt)})`}
                  </p>
                )}
              </Section>

              <Section title="Personnes">
                <ul className="space-y-1 text-sm text-ink">
                  <li>Déclarant : {r.reporter ? displayName(r.reporter) : "compte supprimé"}</li>
                  <li className="flex flex-wrap items-center gap-2">
                    Personne visée : {r.targetUser ? displayName(r.targetUser) : "aucune ou compte supprimé"}
                    {r.targetUser?.role && <Badge tone="neutral">{roleLabel(r.targetUser.role)}</Badge>}
                    {r.targetUser?.suspended && <Badge tone="danger">Compte suspendu</Badge>}
                  </li>
                  {r.exclusion && (
                    <li>
                      Exclusion de l'événement : <Badge tone={r.exclusion.active ? "danger" : "neutral"}>{r.exclusion.active ? "en vigueur" : "levée"}</Badge>
                    </li>
                  )}
                </ul>
              </Section>

              {r.moderation && (
                <Section title="Décision contestée">
                  <div className="rounded-xl bg-surface-muted p-3 text-sm">
                    <p className="font-medium text-ink">
                      {moderationKindLabel(r.moderation.kind)} · {dateTimeLabel(r.moderation.createdAt)}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Par {r.moderation.actor ? displayName(r.moderation.actor) : "compte supprimé"} ({authorRoleLabel(r.moderation.actorRole)})
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-ink-muted [overflow-wrap:anywhere]">Motif : {r.moderation.reason}</p>
                  </div>
                </Section>
              )}

              <Section title="Preuves figées au signalement">
                {r.evidence.length === 0 ? (
                  <p className="text-sm text-ink-subtle">Aucune.</p>
                ) : (
                  <ul className="space-y-2">
                    {r.evidence.map((evidence) => (
                      <EvidenceItem key={evidence.id} reportId={r.id} evidence={evidence} />
                    ))}
                  </ul>
                )}
              </Section>

              {r.context.length > 0 && (
                <Section title="Contexte (messages précédents)">
                  <ol className="space-y-1.5">
                    {r.context.map((message) => (
                      <li key={message.id} className="rounded-lg border border-line p-2 text-sm">
                        <p className="text-xs text-ink-subtle">
                          {message.author ? displayName(message.author) : "Compte supprimé"} ({roleLabel(message.authorRole)}) · {dateTimeLabel(message.createdAt)}
                        </p>
                        <p className="whitespace-pre-wrap break-words text-ink [overflow-wrap:anywhere]">{message.body ?? "Message indisponible"}</p>
                      </li>
                    ))}
                  </ol>
                </Section>
              )}

              {r.status === "open" && <DecisionForm report={r} />}
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={onClose} fullWidth>
            Fermer
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  );
}
