import { useId, useState } from "react";
import { Send } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import FilterChips from "../ui/FilterChips";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { PanelShell, QueryState } from "./ConversationPanels";
import { MessageText } from "./MessageItem";
import { ChatApi } from "../../services/api/Chat.api";
import { useInvalidateModeration, useModerationLog, useRoomReports } from "../../services/hooks/use-chat.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import type { ModerationAction, TeamReport } from "../../interfaces/Chat";
import { dateTimeLabel, displayName } from "../../utils/chat";
import {
  authorRoleLabel,
  isValidNote,
  moderationErrorText,
  moderationKindLabel,
  moderationKindTone,
  NOTE_MAX,
  REASON_MIN,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  reportReasonLabel,
  reportStatusTone,
} from "../../utils/chat-moderation";

// ── Historique de modération de l'événement ──

const ModerationLine = ({ action }: { action: ModerationAction }) => (
  <li className="rounded-xl border border-line p-3">
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <Badge tone={moderationKindTone(action.kind)}>{moderationKindLabel(action.kind)}</Badge>
      <time dateTime={action.createdAt} className="text-xs text-ink-subtle">
        {dateTimeLabel(action.createdAt)}
      </time>
    </p>
    <p className="mt-1 text-xs text-ink-muted">
      Par {action.actor ? displayName(action.actor) : "un compte supprimé"} ({authorRoleLabel(action.actorRole)})
      {action.target && <> · concerne {displayName(action.target)}</>}
    </p>
    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink [overflow-wrap:anywhere]">Motif : {action.reason}</p>
  </li>
);

export const ModerationLogPanel = ({ roomId, onClose }: { roomId: number; onClose: () => void }) => {
  const query = useModerationLog(roomId, true);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <PanelShell title="Modération" subtitle="Mesures prises dans cette conversation" onClose={onClose}>
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={items.length === 0}
        emptyText="Aucune mesure de modération."
      >
        <ul className="flex flex-col gap-2" aria-label="Historique de modération">
          {items.map((action) => (
            <ModerationLine key={action.id} action={action} />
          ))}
        </ul>
        {query.hasNextPage && (
          <Button variant="secondary" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            Voir plus
          </Button>
        )}
      </QueryState>
    </PanelShell>
  );
};

// ── File de signalements de l'équipe ──

type Pending = { report: TeamReport; decision: "upheld" | "rejected" } | null;

const TeamDecisionModal = ({
  report,
  decision,
  onClose,
  onDone,
}: {
  report: TeamReport;
  decision: "upheld" | "rejected";
  onClose: () => void;
  onDone: (notice: string) => void;
}) => {
  const titleId = useId();
  const noteId = useId();
  const invalidate = useInvalidateModeration();
  const [note, setNote] = useState("");
  const [remove, setRemove] = useState(false);
  const [warn, setWarn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const upheld = decision === "upheld";
  const canRemove = upheld && !!(report.target.message?.available || report.target.attachment?.available);
  const canWarn = upheld && !!report.target.user;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await ChatApi.decideReport(report.id, {
        decision,
        note: note.trim(),
        remove: canRemove && remove ? true : undefined,
        warn: canWarn && warn ? true : undefined,
      });
      invalidate();
      onDone(upheld ? "Signalement retenu : le déclarant est informé de votre décision." : "Signalement rejeté : le déclarant est informé de votre décision.");
      onClose();
    } catch (cause) {
      setError(moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "La décision n'a pas pu être enregistrée."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} labelledBy={titleId} size="lg" flush dismissible={!busy}>
      <ModalHeader titleId={titleId} title={upheld ? "Retenir le signalement" : "Rejeter le signalement"} subtitle={reportReasonLabel(report.reason)} onClose={onClose} />
      <ModalBody className="flex flex-col gap-3">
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
            data-autofocus
            className="w-full resize-y rounded-xl border border-line-strong bg-surface p-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          <p className="mt-1 text-xs text-ink-subtle">
            Cette note est visible du déclarant. {REASON_MIN} à {NOTE_MAX} caractères.
          </p>
        </div>
        {(canRemove || canWarn) && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-ink">Mesures associées</legend>
            {canRemove && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={remove} onChange={(event) => setRemove(event.target.checked)} className="h-4 w-4 accent-brand-600" />
                Retirer le contenu signalé
              </label>
            )}
            {canWarn && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={warn} onChange={(event) => setWarn(event.target.checked)} className="h-4 w-4 accent-brand-600" />
                Avertir la personne visée
              </label>
            )}
          </fieldset>
        )}
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button fullWidth variant={upheld ? "danger" : "primary"} loading={busy} disabled={!isValidNote(note)} onClick={() => void submit()}>
          {upheld ? "Retenir" : "Rejeter"}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

const TeamReportCard = ({
  report,
  onDecide,
  onEscalate,
  onJumpTo,
}: {
  report: TeamReport;
  onDecide: (decision: "upheld" | "rejected") => void;
  onEscalate: () => void;
  onJumpTo: (id: number) => void;
}) => {
  const message = report.target.message;
  return (
    <li className="rounded-xl border border-line bg-surface p-3">
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={reportStatusTone(report.status)}>{REPORT_STATUS_LABELS[report.status]}</Badge>
        <Badge tone="neutral">{REPORT_TARGET_LABELS[report.targetType]}</Badge>
        <span className="text-sm font-medium text-ink">{reportReasonLabel(report.reason)}</span>
        <time dateTime={report.createdAt} className="text-xs text-ink-subtle">
          {dateTimeLabel(report.createdAt)}
        </time>
      </p>
      {report.target.user && (
        <p className="mt-1 text-xs text-ink-muted">Personne visée : {displayName(report.target.user)}</p>
      )}
      {message && (
        <div className="mt-2 rounded-lg bg-gray-50 p-2">
          {message.available ? (
            <>
              {message.title && <p className="text-sm font-semibold text-ink">{message.title}</p>}
              {message.body && <MessageText text={message.body} />}
            </>
          ) : (
            <p className="text-sm italic text-ink-subtle">Message plus disponible</p>
          )}
        </div>
      )}
      {report.target.attachment && (
        <p className="mt-2 text-sm text-ink">
          Fichier : {report.target.attachment.name}
          {!report.target.attachment.available && <span className="italic text-ink-subtle"> (plus disponible)</span>}
        </p>
      )}
      {report.details && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-muted [overflow-wrap:anywhere]">« {report.details} »</p>}
      {report.decisionNote && <p className="mt-2 text-sm text-ink-muted">Décision : {report.decisionNote}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {message?.available && (
          <Button size="sm" variant="ghost" onClick={() => onJumpTo(message.id)}>
            Voir dans la conversation
          </Button>
        )}
        {report.status === "open" && report.canDecide && (
          <>
            <Button size="sm" variant="secondary" onClick={() => onDecide("rejected")}>
              Rejeter
            </Button>
            <Button size="sm" variant="danger-soft" onClick={() => onDecide("upheld")}>
              Retenir
            </Button>
            <Button size="sm" variant="ghost" icon={<Send className="h-3.5 w-3.5" />} onClick={onEscalate}>
              Transmettre à l'administration
            </Button>
          </>
        )}
        {report.status === "open" && !report.canDecide && (
          <p className="text-xs text-ink-subtle">Vous ne pouvez pas statuer sur ce signalement (il vous concerne ou concerne un rang supérieur).</p>
        )}
      </div>
    </li>
  );
};

export const ReportsPanel = ({ roomId, onClose, onJumpTo }: { roomId: number; onClose: () => void; onJumpTo: (id: number) => void }) => {
  const [status, setStatus] = useState<"open" | "closed">("open");
  const [pending, setPending] = useState<Pending>(null);
  const [escalating, setEscalating] = useState<TeamReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const invalidate = useInvalidateModeration();
  const query = useRoomReports(roomId, status, true);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const openCount = query.data?.pages[0]?.openCount;

  const escalate = async () => {
    if (!escalating) return;
    setBusy(true);
    setError("");
    try {
      await ChatApi.escalateTeam(escalating.id);
      invalidate();
      setNotice("Signalement transmis à l'administration.");
    } catch (cause) {
      setError(moderationErrorText(getApiErrorCode(cause), getApiErrorMessage(cause, ""), "La transmission a échoué."));
    } finally {
      setBusy(false);
      setEscalating(null);
    }
  };

  return (
    <PanelShell
      title="Signalements"
      subtitle={openCount !== undefined ? `${openCount} en cours d'examen` : "File de l'équipe de l'événement"}
      onClose={onClose}
    >
      <FilterChips
        label="État des signalements"
        value={status}
        onChange={setStatus}
        options={[
          { value: "open", label: openCount ? `À traiter (${openCount})` : "À traiter" },
          { value: "closed", label: "Traités" },
        ]}
      />
      <p className="text-xs text-ink-muted">Les signalements restent anonymes : l'identité du déclarant n'est jamais affichée.</p>
      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      <QueryState
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={items.length === 0}
        emptyText={status === "open" ? "Aucun signalement à traiter." : "Aucun signalement traité."}
      >
        <ul className="flex flex-col gap-2" aria-label="Signalements">
          {items.map((report) => (
            <TeamReportCard
              key={report.id}
              report={report}
              onDecide={(decision) => {
                setNotice("");
                setPending({ report, decision });
              }}
              onEscalate={() => setEscalating(report)}
              onJumpTo={(id) => {
                onJumpTo(id);
                onClose();
              }}
            />
          ))}
        </ul>
        {query.hasNextPage && (
          <Button variant="secondary" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            Voir plus
          </Button>
        )}
      </QueryState>
      {pending && (
        <TeamDecisionModal report={pending.report} decision={pending.decision} onClose={() => setPending(null)} onDone={setNotice} />
      )}
      <ConfirmDialog
        isOpen={escalating !== null}
        title="Transmettre à l'administration ?"
        message="Le signalement sort de la file de l'équipe et sera examiné par l'administration. Cette action est définitive."
        confirmLabel="Transmettre"
        loading={busy}
        onConfirm={() => void escalate()}
        onCancel={() => setEscalating(null)}
      />
    </PanelShell>
  );
};
