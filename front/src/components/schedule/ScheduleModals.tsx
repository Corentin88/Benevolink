import { useId, useState, type ReactNode } from "react";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import Button from "../ui/Button";
import Alert from "../ui/Alert";
import ImpactSummary from "./ImpactSummary";
import { fieldClasses } from "../tasks/TaskEditors";
import type { ScheduleImpact } from "../../interfaces/Schedule";
import type { TaskSlot } from "../../interfaces/Task";
import { useScheduleMutations } from "../../services/hooks/use-schedule.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { formatSlot, isoToSlotFields, isoToZonedInput, slotFieldsToIso, zonedInputToIso } from "../../utils/event-time";

const errorText = (e: unknown) =>
  getApiErrorCode(e) === "STALE_VERSION"
    ? "Ce créneau venait d'être modifié par un autre membre de l'équipe : les données ont été rechargées, rouvrez la fenêtre."
    : getApiErrorMessage(e, "L'opération a échoué.");

/**
 * Cadre commun en deux temps : 1) saisie et « Voir les conséquences » (aperçu `dryRun`, rien
 * n'est enregistré) ; 2) récapitulatif et confirmation. Toute modification du formulaire annule
 * l'aperçu. Les erreurs affichées sont celles de l'API.
 */
function TwoStepModal({
  isOpen,
  title,
  subtitle,
  timezone,
  mode,
  confirmLabel,
  onClose,
  preview,
  apply,
  onDone,
  children,
}: {
  isOpen: boolean;
  title: string;
  subtitle: string;
  timezone: string;
  mode: "reschedule" | "cancel";
  confirmLabel: string;
  onClose: () => void;
  /** Renvoie un message de validation locale, ou l'aperçu de l'API */
  preview: () => Promise<ScheduleImpact> | string;
  apply: () => Promise<ScheduleImpact>;
  onDone: (impact: ScheduleImpact) => void;
  children: (invalidate: () => void) => ReactNode;
}) {
  const titleId = useId();
  const [impact, setImpact] = useState<ScheduleImpact | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const runPreview = async () => {
    setError("");
    const result = preview();
    if (typeof result === "string") return setError(result);
    setBusy(true);
    try {
      setImpact(await result);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const runApply = async () => {
    setError("");
    setBusy(true);
    try {
      onDone(await apply());
      onClose();
    } catch (e) {
      setImpact(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => !busy && onClose()} labelledBy={titleId} size="lg" flush dismissible={!busy}>
      <ModalHeader titleId={titleId} title={title} subtitle={subtitle} onClose={onClose} />
      <ModalBody className="flex flex-col gap-4">
        {children(() => setImpact(null))}
        {impact && <ImpactSummary impact={impact} timezone={timezone} mode={mode} />}
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Fermer
        </Button>
        {impact ? (
          <Button fullWidth variant={mode === "cancel" ? "danger" : "primary"} loading={busy} onClick={runApply}>
            {confirmLabel}
          </Button>
        ) : (
          <Button fullWidth loading={busy} onClick={runPreview}>
            Voir les conséquences
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}

const ReasonField = ({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) => (
  <label className="text-sm font-medium text-ink">
    {label} <span className="text-red-600" aria-hidden="true">*</span>
    <textarea
      className={`${fieldClasses} mt-1 min-h-20 resize-y`}
      maxLength={1000}
      value={value}
      placeholder="Communiqué aux bénévoles concernés (5 caractères minimum)"
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
);

const reasonIssue = (reason: string) =>
  reason.trim().length < 5 ? "Indiquez un motif d'au moins 5 caractères : il sera transmis aux bénévoles." : null;

// ───────────────────────── Nouvel horaire d'un créneau ─────────────────────────

export function RescheduleSlotModal({
  slot,
  taskName,
  timezone,
  onClose,
  onDone,
}: {
  slot: TaskSlot;
  taskName: string;
  timezone: string;
  onClose: () => void;
  onDone: (impact: ScheduleImpact) => void;
}) {
  const { rescheduleSlot } = useScheduleMutations();
  const [fields, setFields] = useState(() => isoToSlotFields(slot.start, slot.end, timezone));
  const [reason, setReason] = useState("");

  const body = (dryRun: boolean) => {
    const { start, end } = slotFieldsToIso(fields.date, fields.startTime, fields.endTime, timezone);
    return { start, end, reason: reason.trim(), version: slot.version, dryRun };
  };

  return (
    <TwoStepModal
      isOpen
      title="Nouvel horaire du créneau"
      subtitle={`${taskName} · actuellement ${formatSlot(slot.start, slot.end, timezone)}`}
      timezone={timezone}
      mode="reschedule"
      confirmLabel="Confirmer le nouvel horaire"
      onClose={onClose}
      onDone={onDone}
      preview={() => {
        if (!fields.date || !fields.startTime || !fields.endTime) return "Renseignez le jour et les heures.";
        return reasonIssue(reason) ?? rescheduleSlot.mutateAsync([slot.id, body(true)]);
      }}
      apply={() => rescheduleSlot.mutateAsync([slot.id, body(false)])}
    >
      {(invalidate) => (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                ["date", "Jour", "date"],
                ["startTime", "Début", "time"],
                ["endTime", "Fin", "time"],
              ] as const
            ).map(([key, label, type]) => (
              <label key={key} className="text-xs text-ink-muted">
                {label}
                <input
                  type={type}
                  className={fieldClasses}
                  value={fields[key]}
                  onChange={(e) => {
                    setFields({ ...fields, [key]: e.target.value });
                    invalidate();
                  }}
                />
              </label>
            ))}
          </div>
          <p className="text-xs text-ink-subtle">
            Heure locale ({timezone}). Une heure de fin antérieure au début désigne le lendemain.
          </p>
          <ReasonField
            label="Motif du changement"
            value={reason}
            onChange={(v) => {
              setReason(v);
              invalidate();
            }}
          />
        </>
      )}
    </TwoStepModal>
  );
}

// ───────────────────────── Annulation d'un créneau ─────────────────────────

export function CancelSlotModal({
  slot,
  taskName,
  timezone,
  onClose,
  onDone,
}: {
  slot: TaskSlot;
  taskName: string;
  timezone: string;
  onClose: () => void;
  onDone: (impact: ScheduleImpact) => void;
}) {
  const { cancelSlot } = useScheduleMutations();
  const [reason, setReason] = useState("");
  const body = (dryRun: boolean) => ({ reason: reason.trim(), version: slot.version, dryRun });
  return (
    <TwoStepModal
      isOpen
      title="Annuler le créneau"
      subtitle={`${taskName} · ${formatSlot(slot.start, slot.end, timezone)}`}
      timezone={timezone}
      mode="cancel"
      confirmLabel="Annuler le créneau"
      onClose={onClose}
      onDone={onDone}
      preview={() => reasonIssue(reason) ?? cancelSlot.mutateAsync([slot.id, body(true)])}
      apply={() => cancelSlot.mutateAsync([slot.id, body(false)])}
    >
      {(invalidate) => (
        <>
          <Alert tone="info">
            L'annulation est définitive : le créneau reste visible comme annulé et ses inscriptions sont conservées dans
            l'historique. Pour simplement arrêter les inscriptions, fermez plutôt le créneau.
          </Alert>
          <ReasonField
            label="Motif de l'annulation"
            value={reason}
            onChange={(v) => {
              setReason(v);
              invalidate();
            }}
          />
        </>
      )}
    </TwoStepModal>
  );
}

// ───────────────────────── Report de l'événement ─────────────────────────

export function RescheduleEventModal({
  event,
  onClose,
  onDone,
}: {
  event: { id: number; start: string; end: string; timezone: string };
  onClose: () => void;
  onDone: (impact: ScheduleImpact) => void;
}) {
  const { rescheduleEvent } = useScheduleMutations();
  const tz = event.timezone;
  const [start, setStart] = useState(() => isoToZonedInput(event.start, tz));
  const [end, setEnd] = useState(() => isoToZonedInput(event.end, tz));
  const [reason, setReason] = useState("");

  const body = (dryRun: boolean) => ({
    start: zonedInputToIso(start, tz),
    end: zonedInputToIso(end, tz),
    reason: reason.trim(),
    dryRun,
  });

  return (
    <TwoStepModal
      isOpen
      title="Reporter l'événement"
      subtitle={`Actuellement ${formatSlot(event.start, event.end, tz)}`}
      timezone={tz}
      mode="reschedule"
      confirmLabel="Confirmer le report"
      onClose={onClose}
      onDone={onDone}
      preview={() => {
        if (!start || !end) return "Renseignez le nouveau début et la nouvelle fin.";
        return reasonIssue(reason) ?? rescheduleEvent.mutateAsync([event.id, body(true)]);
      }}
      apply={() => rescheduleEvent.mutateAsync([event.id, body(false)])}
    >
      {(invalidate) => (
        <>
          <p className="text-sm text-ink-muted">
            Les créneaux « avant » et « pendant » suivent le nouveau début, les créneaux « après » suivent la nouvelle
            fin ; leur durée est conservée. Les bénévoles engagés devront reconfirmer.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm font-medium text-ink">
              Nouveau début
              <input
                type="datetime-local"
                className={`${fieldClasses} mt-1`}
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  invalidate();
                }}
              />
            </label>
            <label className="text-sm font-medium text-ink">
              Nouvelle fin
              <input
                type="datetime-local"
                className={`${fieldClasses} mt-1`}
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value);
                  invalidate();
                }}
              />
            </label>
          </div>
          <p className="text-xs text-ink-subtle">Heure locale ({tz}).</p>
          <ReasonField
            label="Motif du report"
            value={reason}
            onChange={(v) => {
              setReason(v);
              invalidate();
            }}
          />
        </>
      )}
    </TwoStepModal>
  );
}
