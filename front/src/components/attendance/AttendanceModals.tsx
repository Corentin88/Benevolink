import { useId, useState } from "react";
import Alert from "../ui/Alert";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { ModalBody, ModalFooter, ModalHeader } from "../ui/ModalSections";
import { fieldClasses } from "../tasks/TaskEditors";
import { ATTACHMENT_ACCEPT, ATTACHMENT_MAX_BYTES, formatMinutes } from "../../config/applicationDisplay";
import type {
  AbsenceStatus,
  AttendanceOutcome,
  ClaimKind,
  TrackedAssignment,
  TrackedSlot,
} from "../../interfaces/Attendance";
import { useAttendanceActions } from "../../services/hooks/use-attendance.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { formatSlot } from "../../utils/event-time";

const slotMinutes = (slot: { start: string; end: string }) =>
  Math.round((new Date(slot.end).getTime() - new Date(slot.start).getTime()) / 60_000);

const OUTCOMES: { value: AttendanceOutcome; label: string; hint: string }[] = [
  { value: "present", label: "Présent", hint: "Mission effectuée en entier (après la fin du créneau)." },
  { value: "partial", label: "Départ anticipé", hint: "Participation partielle : indiquez la durée réellement effectuée." },
  { value: "absent", label: "Absent", hint: "Absence complète (possible dès le début du créneau)." },
];

const ABSENCES: { value: AbsenceStatus; label: string }[] = [
  { value: "pending", label: "À examiner (le bénévole peut envoyer une justification)" },
  { value: "justified", label: "Justifiée (aucune pénalité)" },
  { value: "unjustified", label: "Injustifiée (pénalité de karma applicable, aucun score modifié)" },
];

/**
 * Pointage ou correction d'une affectation par l'équipe. Le pointage en vigueur connu est
 * transmis (`expectedRecordId`) : si un autre membre a pointé entre-temps, l'API refuse.
 */
export const RecordAttendanceModal = ({
  assignment,
  slot,
  tz,
  initialOutcome,
  onClose,
  onDone,
}: {
  assignment: TrackedAssignment;
  slot: TrackedSlot;
  tz: string;
  initialOutcome: AttendanceOutcome;
  onClose: () => void;
  onDone: (text: string) => void;
}) => {
  const titleId = useId();
  const { record } = useAttendanceActions();
  const current = assignment.current;
  const [outcome, setOutcome] = useState<AttendanceOutcome>(initialOutcome);
  const [absence, setAbsence] = useState<AbsenceStatus>(current?.absenceStatus ?? "pending");
  const [minutes, setMinutes] = useState(String(current?.minutesWorked ?? ""));
  // Remplaçant de dernière minute parti avant la fin : décision explicite sur le bonus
  const hasBonus = assignment.lateReplacement !== null;
  const [bonus, setBonus] = useState<"" | "yes" | "no">(
    current?.outcome === "partial" && assignment.lateReplacement === "confirmed"
      ? "yes"
      : current?.outcome === "partial" && assignment.lateReplacement === "dismissed"
        ? "no"
        : "",
  );
  const [note, setNote] = useState(current?.note ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const total = slotMinutes(slot);
  // Statuer sur une absence « à examiner » n'est pas une correction (pas de motif exigé)
  const decidingAbsence = current?.outcome === "absent" && current.absenceStatus === "pending" && outcome === "absent";
  const isCorrection = !!current && !decidingAbsence;

  const submit = async () => {
    setError("");
    const minutesWorked = Number(minutes);
    if (outcome === "partial" && (!Number.isInteger(minutesWorked) || minutesWorked < 1 || minutesWorked >= total)) {
      setError(`Indiquez une durée entre 1 et ${total - 1} minutes.`);
      return;
    }
    if (outcome === "partial" && hasBonus && !bonus) {
      setError("Indiquez si le départ anticipé est justifié (bonus retenu) ou non (aucun bonus).");
      return;
    }
    if (isCorrection && !reason.trim()) {
      setError("Indiquez le motif de la correction.");
      return;
    }
    try {
      await record.mutateAsync({
        assignmentId: assignment.id,
        input: {
          outcome,
          absenceStatus: outcome === "absent" ? absence : undefined,
          minutesWorked: outcome === "partial" ? minutesWorked : undefined,
          replacementBonus: outcome === "partial" && hasBonus ? bonus === "yes" : undefined,
          note: note.trim() || undefined,
          expectedRecordId: current?.id ?? null,
          correctionReason: isCorrection ? reason.trim() : undefined,
        },
      });
      onClose();
      onDone(`Pointage enregistré pour ${assignment.volunteer.name}.`);
    } catch (e) {
      setError(
        getApiErrorCode(e) === "STALE_ATTENDANCE"
          ? "Un autre membre de l'équipe vient de pointer cette mission : les données ont été rechargées, vérifiez avant de recommencer."
          : getApiErrorMessage(e, "Le pointage n'a pas pu être enregistré."),
      );
    }
  };

  const busy = record.isPending;
  return (
    <Modal isOpen onClose={() => !busy && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title={isCorrection ? "Corriger le pointage" : "Pointer la participation"}
        subtitle={`${assignment.volunteer.name} · ${slot.task.name} · ${formatSlot(slot.start, slot.end, tz)}`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">Participation</legend>
          {OUTCOMES.map((o) => (
            <label key={o.value} className="flex items-start gap-2 text-sm text-ink">
              <input
                type="radio"
                name="outcome"
                className="radio radio-sm mt-0.5"
                checked={outcome === o.value}
                onChange={() => setOutcome(o.value)}
              />
              <span>
                <span className="font-medium">{o.label}</span>
                <span className="block text-xs text-ink-muted">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {outcome === "partial" && (
          <label className="text-sm font-medium text-ink">
            Durée effectuée (minutes, créneau de {formatMinutes(total)})
            <input
              type="number"
              min={1}
              max={total - 1}
              className={`${fieldClasses} mt-1`}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
        )}
        {outcome === "partial" && hasBonus && (
          <fieldset className="flex flex-col gap-2 rounded-xl border border-line bg-surface-muted p-3">
            <legend className="px-1 text-sm font-medium text-ink">Bonus de remplacement de dernière minute</legend>
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="radio" name="bonus" className="radio radio-sm mt-0.5" checked={bonus === "yes"} onChange={() => setBonus("yes")} />
              <span>Départ justifié : bonus retenu</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="radio" name="bonus" className="radio radio-sm mt-0.5" checked={bonus === "no"} onChange={() => setBonus("no")} />
              <span>Départ non justifié ou bonus refusé : aucun bonus</span>
            </label>
          </fieldset>
        )}
        {outcome === "absent" && (
          <label className="text-sm font-medium text-ink">
            Absence
            <select className={`${fieldClasses} mt-1`} value={absence} onChange={(e) => setAbsence(e.target.value as AbsenceStatus)}>
              {ABSENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm font-medium text-ink">
          Observation (facultative, visible par le bénévole)
          <textarea
            className={`${fieldClasses} mt-1 min-h-16 resize-y`}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {isCorrection && (
          <label className="text-sm font-medium text-ink">
            Motif de la correction (obligatoire, conservé dans l'historique)
            <input className={`${fieldClasses} mt-1`} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button fullWidth loading={busy} onClick={submit}>
          Enregistrer
        </Button>
      </ModalFooter>
    </Modal>
  );
};

/** Traitement d'une demande du bénévole par l'équipe. */
export const ResolveClaimModal = ({
  claimId,
  accepted,
  volunteer,
  onClose,
  onDone,
}: {
  claimId: number;
  accepted: boolean;
  volunteer: string;
  onClose: () => void;
  onDone: (text: string) => void;
}) => {
  const titleId = useId();
  const { resolveClaim } = useAttendanceActions();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const busy = resolveClaim.isPending;
  const submit = async () => {
    setError("");
    try {
      await resolveClaim.mutateAsync({ claimId, accepted, note: note.trim() });
      onClose();
      onDone(
        accepted
          ? "Demande acceptée. Pensez à corriger le pointage si nécessaire."
          : "Demande rejetée : le pointage reste inchangé.",
      );
    } catch (e) {
      setError(getApiErrorMessage(e, "La décision n'a pas pu être enregistrée."));
    }
  };
  return (
    <Modal isOpen onClose={() => !busy && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title={accepted ? "Accepter la demande ?" : "Rejeter la demande ?"}
        subtitle={volunteer}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          {accepted
            ? "La demande est close comme acceptée. Le pointage n'est pas modifié automatiquement : corrigez-le ensuite (motif tracé)."
            : "La demande est close comme rejetée ; le pointage reste inchangé."}
        </p>
        <label className="text-sm font-medium text-ink">
          Réponse au bénévole (facultative)
          <textarea
            className={`${fieldClasses} mt-1 min-h-16 resize-y`}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button variant={accepted ? "primary" : "danger"} fullWidth loading={busy} onClick={submit}>
          {accepted ? "Accepter" : "Rejeter"}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

/** Demande du bénévole : justification d'absence ou correction, justificatif facultatif. */
export const ClaimModal = ({
  assignmentId,
  kind,
  subtitle,
  onClose,
  onDone,
}: {
  assignmentId: number;
  kind: ClaimKind;
  subtitle: string;
  onClose: () => void;
  onDone: (text: string, tone: "success" | "error") => void;
}) => {
  const titleId = useId();
  const { createClaim } = useAttendanceActions();
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const busy = createClaim.isPending;
  const submit = async () => {
    setError("");
    if (!message.trim()) {
      setError("Expliquez votre demande en quelques mots.");
      return;
    }
    if (file && file.size > ATTACHMENT_MAX_BYTES) {
      setError("Fichier trop volumineux (2 Mo maximum).");
      return;
    }
    try {
      await createClaim.mutateAsync({ assignmentId, kind, message: message.trim(), file });
      onClose();
      onDone("Demande envoyée à l'équipe organisatrice.", "success");
    } catch (e) {
      if (e instanceof Error && e.message === "ATTACHMENT_FAILED") {
        onClose();
        onDone(
          `Demande envoyée, mais le justificatif n'a pas pu être joint : ${getApiErrorMessage(e.cause, "erreur inconnue")}`,
          "error",
        );
        return;
      }
      setError(getApiErrorMessage(e, "La demande n'a pas pu être envoyée."));
    }
  };
  return (
    <Modal isOpen onClose={() => !busy && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title={kind === "justification" ? "Justifier mon absence" : "Signaler une erreur de pointage"}
        subtitle={subtitle}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          L'équipe organisatrice examinera votre demande. Vous ne pouvez pas valider vous-même votre participation.
        </p>
        <label className="text-sm font-medium text-ink">
          {kind === "justification" ? "Motif de l'absence" : "Ce qui est inexact"}
          <textarea
            className={`${fieldClasses} mt-1 min-h-20 resize-y`}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <label className="text-sm font-medium text-ink">
          Justificatif (facultatif : PDF, PNG ou JPEG, 2 Mo)
          <input
            type="file"
            accept={ATTACHMENT_ACCEPT}
            className="file-input file-input-sm mt-1 w-full"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <span className="mt-1 block text-xs font-normal text-ink-muted">
            Visible uniquement par vous et l'équipe de l'événement, supprimé automatiquement après examen.
          </span>
        </label>
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={busy}>
          Annuler
        </Button>
        <Button fullWidth loading={busy} onClick={submit}>
          Envoyer
        </Button>
      </ModalFooter>
    </Modal>
  );
};
