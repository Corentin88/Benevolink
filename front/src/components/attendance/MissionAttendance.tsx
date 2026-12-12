import { useState } from "react";
import { MessageSquareWarning, Paperclip } from "lucide-react";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import ScanStatusBadge from "../attachments/ScanStatusBadge";
import Button from "../ui/Button";
import { ClaimModal } from "./AttendanceModals";
import { attendanceMeta, formatMinutes } from "../../config/applicationDisplay";
import type { MyAssignment } from "../../interfaces/Application";
import type { MyAttendance } from "../../interfaces/Attendance";
import { formatEventDate, formatSlot } from "../../utils/event-time";

const CLAIM_STATUS = { open: "en cours d'examen", accepted: "acceptée", rejected: "rejetée" } as const;

/**
 * Résultat de participation d'une mission (vue bénévole) : pointage de l'équipe, observation,
 * demandes envoyées. Le bénévole peut justifier une absence ou signaler une erreur, jamais
 * valider sa présence lui-même.
 */
const MissionAttendance = ({ mission, result }: { mission: MyAssignment; result: MyAttendance | undefined }) => {
  const [claimKind, setClaimKind] = useState<"justification" | "correction" | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; tone: "success" | "error" } | null>(null);
  if (!result) return null;
  const tz = mission.slot.event.timezone;
  const { current } = result;
  const meta = attendanceMeta(current.outcome, current.absenceStatus);
  const open = result.claims.find((c) => c.status === "open");
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {current.outcome === "partial" && current.minutesWorked && (
          <span className="text-xs text-ink-muted">Durée effectuée : {formatMinutes(current.minutesWorked)}</span>
        )}
        <span className="text-xs text-ink-subtle">pointé le {formatEventDate(current.recordedAt, tz)}</span>
      </div>
      {current.note && <p className="text-ink-muted">Observation de l'équipe : « {current.note} »</p>}
      {current.correctionReason && (
        <p className="text-xs text-ink-subtle">Pointage corrigé : « {current.correctionReason} »</p>
      )}
      {result.claims.map((c) => (
        <p key={c.id} className="flex flex-wrap items-center gap-1 text-xs text-ink-muted">
          Votre {c.kind === "justification" ? "justification" : "demande de correction"} : {CLAIM_STATUS[c.status]}
          {c.attachment && (
            <span className="inline-flex items-center gap-1">
              · <Paperclip className="w-3 h-3" aria-hidden="true" />
              {c.attachment.purged_at ? "justificatif supprimé" : c.attachment.file_name}
              <ScanStatusBadge status={c.attachment.scan_status} />
            </span>
          )}
          {c.resolutionNote && <span>· « {c.resolutionNote} »</span>}
        </p>
      ))}
      {feedback && <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>}
      {!open && (
        <div className="flex flex-wrap gap-2">
          {current.outcome === "absent" && current.absenceStatus !== "justified" && (
            <Button size="sm" variant="secondary" onClick={() => setClaimKind("justification")}>
              Justifier mon absence
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={<MessageSquareWarning className="w-4 h-4" />}
            onClick={() => setClaimKind("correction")}
          >
            Signaler une erreur
          </Button>
        </div>
      )}
      {claimKind && (
        <ClaimModal
          assignmentId={mission.id}
          kind={claimKind}
          subtitle={`${mission.slot.task.name} · ${formatSlot(mission.slot.start, mission.slot.end, tz)}`}
          onClose={() => setClaimKind(null)}
          onDone={(text, tone) => setFeedback({ text, tone })}
        />
      )}
    </div>
  );
};

export default MissionAttendance;
