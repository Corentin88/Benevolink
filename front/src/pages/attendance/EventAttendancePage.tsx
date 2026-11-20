import { useState } from "react";
import { Link, useParams } from "react-router";
import { Check, CircleAlert, ClipboardList, Download, FileText, History, Hourglass, LogOut, Pencil, UserX, X } from "lucide-react";
import PageHeader from "../../components/Header";
import EventStatusBadge from "../../components/events/EventStatusBadge";
import { RecordAttendanceModal, ResolveClaimModal } from "../../components/attendance/AttendanceModals";
import VolunteerProfileModal from "../../components/engagement/VolunteerProfileModal";
import Alert from "../../components/ui/Alert";
import Badge, { type BadgeTone } from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import StatCard from "../../components/ui/StatCard";
import UiEmptyState from "../../components/ui/EmptyState";
import { buttonClasses } from "../../components/ui/button.styles";
import { attendanceMeta, formatMinutes } from "../../config/applicationDisplay";
import type { EventStatus } from "../../interfaces/Event";
import type {
  AttendanceClaim,
  AttendanceOutcome,
  AttendanceRecord,
  SlotPhase,
  TrackedAssignment,
  TrackedSlot,
} from "../../interfaces/Attendance";
import { AttendanceApi } from "../../services/api/Attendance.api";
import { useAttendanceActions, useEventAttendance } from "../../services/hooks/use-attendance.service";
import { getApiErrorCode, getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import ScanStatusBadge from "../../components/attachments/ScanStatusBadge";
import { SCANNING_MESSAGE, scanStatusMeta } from "../../utils/chat-files";
import { formatEventDate, formatEventTime, formatSlot } from "../../utils/event-time";

type Filter = "todo" | "finished" | "in_progress" | "upcoming" | "claims" | "all";
type Feedback = { tone: "success" | "error"; text: string } | null;
type Action =
  | { kind: "record"; a: TrackedAssignment; slot: TrackedSlot; outcome: AttendanceOutcome }
  | { kind: "present"; a: TrackedAssignment; slot: TrackedSlot }
  | { kind: "resolve"; a: TrackedAssignment; claim: AttendanceClaim; accepted: boolean }
  | null;

const PHASE_META: Record<SlotPhase, { label: string; tone: BadgeTone }> = {
  upcoming: { label: "À venir", tone: "neutral" },
  in_progress: { label: "En cours", tone: "info" },
  finished: { label: "Terminé", tone: "brand" },
};

const dateTime = (iso: string, tz: string) => `${formatEventDate(iso, tz)} à ${formatEventTime(iso, tz)}`;

const recordLabel = (r: AttendanceRecord) => {
  const meta = attendanceMeta(r.outcome, r.absenceStatus);
  return r.outcome === "partial" && r.minutesWorked ? `${meta.label} (${formatMinutes(r.minutesWorked)})` : meta.label;
};

/**
 * Suivi des participations d'un événement (/event/:id/presences) : l'équipe pointe chaque
 * bénévole affecté (présence, départ anticipé, absence), corrige avec motif tracé et traite les
 * demandes des bénévoles. Une affectation n'est jamais réputée effectuée sans pointage.
 */
const EventAttendancePage = () => {
  const params = useParams();
  const eventId = Number(params.id);
  const valid = Number.isInteger(eventId) && eventId > 0;
  const { data, isLoading, isError, error } = useEventAttendance(valid ? eventId : 0, valid);
  const { record } = useAttendanceActions();
  const [filter, setFilter] = useState<Filter>("todo");
  const [action, setAction] = useState<Action>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [downloading, setDownloading] = useState<number | null>(null);
  // Profil du bénévole (lot 6d.3) : consultation seule, sans effet sur le pointage
  const [profile, setProfile] = useState<{ id: number; name: string } | null>(null);

  if (isLoading) return <LoadingState label="Chargement des participations…" className="py-10" />;
  if (!valid || isError || !data)
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>
          {getApiErrorStatus(error) === 403
            ? "Vous ne gérez pas l'association de cet événement."
            : getApiErrorMessage(error, "Événement introuvable ou inaccessible.")}
        </Alert>
      </div>
    );

  const tz = data.event.timezone;
  const matches = (f: Filter, s: TrackedSlot, a: TrackedAssignment) => {
    if (f === "todo")
      return s.status !== "cancelled" && s.phase !== "upcoming" && (!a.current || a.current.absenceStatus === "pending" || !!a.openClaim);
    if (f === "claims") return !!a.openClaim;
    return f === "all" || s.phase === f;
  };
  const groups = data.slots
    .map((s) => ({ slot: s, rows: s.assignments.filter((a) => matches(filter, s, a)) }))
    .filter((g) => g.rows.length > 0);
  const count = (f: Filter) => data.slots.reduce((n, s) => n + s.assignments.filter((a) => matches(f, s, a)).length, 0);

  const notify = (text: string, tone: "success" | "error" = "success") => setFeedback({ tone, text });

  const download = async (claim: AttendanceClaim) => {
    setDownloading(claim.id);
    try {
      await AttendanceApi.downloadClaimAttachment(claim.id, claim.attachment!.file_name);
    } catch (e) {
      notify(
        getApiErrorStatus(e) === 409
          ? SCANNING_MESSAGE
          : getApiErrorStatus(e) === 410
            ? getApiErrorCode(e) === "ATTACHMENT_INFECTED" || getApiErrorCode(e) === "ATTACHMENT_SCAN_FAILED"
              ? getApiErrorMessage(e, "Ce justificatif a été refusé par l'analyse antivirus.")
              : "Ce justificatif a été supprimé (durée de conservation écoulée)."
            : "Le justificatif n'a pas pu être téléchargé.",
        "error",
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Suivi des participations"
        subtitle={data.event.name || "Événement sans titre"}
        maxWidth="max-w-5xl"
        backButton={{ fallbackTo: `/event/${data.event.id}`, label: "Fiche de l'événement" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-5xl mx-auto flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
              <EventStatusBadge status={data.event.status as EventStatus} />
              <span>Heure locale : {tz}</span>
            </div>
            <Link to={`/event/${data.event.id}/candidatures`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              Candidatures
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Effectuées" value={data.totals.present} icon={Check} />
            <StatCard label="Partielles" value={data.totals.partial} icon={LogOut} />
            <StatCard label="Absences" value={data.totals.absent} icon={UserX} />
            <StatCard label="À pointer" value={data.totals.toRecord} icon={Hourglass} />
          </div>
          <p className="text-xs text-ink-muted">
            Une mission acceptée n'est jamais comptée comme effectuée sans pointage. Présence : après la fin du créneau ;
            absence ou départ anticipé : dès son début. Chaque correction garde l'auteur, la date et le motif.
          </p>

          <FilterChips
            label="Afficher"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "todo", label: "À traiter", count: count("todo") },
              { value: "claims", label: "Demandes", count: data.totals.openClaims },
              { value: "finished", label: "Terminés", count: count("finished") },
              { value: "in_progress", label: "En cours", count: count("in_progress") },
              { value: "upcoming", label: "À venir", count: count("upcoming") },
              { value: "all", label: "Tous", count: count("all") },
            ]}
          />
          {feedback && <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>}

          {groups.length === 0 ? (
            <UiEmptyState
              icon={<Check className="w-6 h-6" />}
              title="Rien à afficher"
              description={filter === "todo" ? "Aucun pointage en attente pour le moment." : "Aucun bénévole affecté pour ce filtre."}
            />
          ) : (
            groups.map(({ slot, rows }) => {
              const cancelled = slot.status === "cancelled";
              return (
                <Card as="section" key={slot.id} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{slot.task.name}</span>
                    <span className="text-sm text-ink-muted">{formatSlot(slot.start, slot.end, tz)}</span>
                    {cancelled ? (
                      <Badge tone="danger">Créneau annulé</Badge>
                    ) : (
                      <Badge tone={PHASE_META[slot.phase].tone}>{PHASE_META[slot.phase].label}</Badge>
                    )}
                  </div>
                  <ul className="flex flex-col divide-y divide-gray-100">
                    {rows.map((a) => {
                      const meta = a.current ? attendanceMeta(a.current.outcome, a.current.absenceStatus) : null;
                      const started = slot.phase !== "upcoming";
                      const finished = slot.phase === "finished";
                      const canAct = !cancelled && started;
                      return (
                        <li key={a.id} className="flex flex-col gap-2 py-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-col gap-1">
                              <span className="flex flex-wrap items-center gap-x-2">
                                <span className="font-medium text-ink">{a.volunteer.name}</span>
                                <button
                                  type="button"
                                  onClick={() => setProfile({ id: a.volunteer.id, name: a.volunteer.name })}
                                  className="text-xs font-medium text-brand-600 hover:text-brand-700 hover:underline"
                                >
                                  Profil
                                </button>
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {meta ? (
                                  <Badge tone={meta.tone}>{recordLabel(a.current!)}</Badge>
                                ) : (
                                  <Badge tone={started ? "warning" : "neutral"}>
                                    {started ? "Présence non vérifiée" : "Mission à venir"}
                                  </Badge>
                                )}
                                {a.lateReplacement && (
                                  <Badge tone={a.lateReplacement === "confirmed" ? "brand" : a.lateReplacement === "dismissed" ? "neutral" : "violet"}>
                                    Remplacement de dernière minute
                                    {a.lateReplacement === "confirmed" ? " · bonus retenu" : a.lateReplacement === "dismissed" ? " · sans bonus" : ""}
                                  </Badge>
                                )}
                              </div>
                              {a.current && (
                                <p className="text-xs text-ink-muted">
                                  Pointé le {dateTime(a.current.recordedAt, tz)}
                                  {a.current.recordedBy && ` par ${a.current.recordedBy}`}
                                  {a.current.note && ` · « ${a.current.note} »`}
                                </p>
                              )}
                            </div>
                            {canAct && (
                              <div className="flex flex-wrap gap-2">
                                {!a.current ? (
                                  <>
                                    <Button
                                      size="sm"
                                      icon={<Check className="w-4 h-4" />}
                                      disabled={!finished}
                                      title={finished ? undefined : "Possible après la fin du créneau"}
                                      onClick={() => setAction({ kind: "present", a, slot })}
                                    >
                                      Présent
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      icon={<LogOut className="w-4 h-4" />}
                                      onClick={() => setAction({ kind: "record", a, slot, outcome: "partial" })}
                                    >
                                      Départ anticipé
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="danger-soft"
                                      icon={<UserX className="w-4 h-4" />}
                                      onClick={() => setAction({ kind: "record", a, slot, outcome: "absent" })}
                                    >
                                      Absent
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant={a.current.absenceStatus === "pending" ? "primary" : "secondary"}
                                    icon={<Pencil className="w-4 h-4" />}
                                    onClick={() => setAction({ kind: "record", a, slot, outcome: a.current!.outcome })}
                                  >
                                    {a.current.absenceStatus === "pending" ? "Statuer sur l'absence" : "Corriger"}
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>

                          {a.openClaim && (
                            <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                              <p className="flex items-center gap-1.5 font-medium text-amber-900">
                                <CircleAlert className="w-4 h-4" aria-hidden="true" />
                                {a.openClaim.kind === "justification" ? "Justification d'absence" : "Demande de correction"} du{" "}
                                {dateTime(a.openClaim.createdAt, tz)}
                              </p>
                              {a.openClaim.message && <p className="text-ink">« {a.openClaim.message} »</p>}
                              {a.openClaim.attachment && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <FileText className="w-4 h-4 text-ink-muted" aria-hidden="true" />
                                  <span>{a.openClaim.attachment.file_name}</span>
                                  {a.openClaim.attachment.purged_at ? (
                                    <span className="text-xs text-ink-muted">supprimé</span>
                                  ) : (
                                    <>
                                    <ScanStatusBadge status={a.openClaim.attachment.scan_status} />
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      icon={<Download className="w-4 h-4" />}
                                      disabled={!!scanStatusMeta(a.openClaim.attachment.scan_status)?.blocked}
                                      loading={downloading === a.openClaim.id}
                                      onClick={() => download(a.openClaim!)}
                                    >
                                      Télécharger
                                    </Button>
                                    </>
                                  )}
                                </div>
                              )}
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  icon={<Check className="w-4 h-4" />}
                                  onClick={() => setAction({ kind: "resolve", a, claim: a.openClaim!, accepted: true })}
                                >
                                  Accepter
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger-soft"
                                  icon={<X className="w-4 h-4" />}
                                  onClick={() => setAction({ kind: "resolve", a, claim: a.openClaim!, accepted: false })}
                                >
                                  Rejeter
                                </Button>
                              </div>
                            </div>
                          )}

                          {(a.history.length > 1 || a.claims.some((c) => c.status !== "open")) && (
                            <details className="text-xs text-ink-muted">
                              <summary className="flex cursor-pointer items-center gap-1">
                                <History className="w-3.5 h-3.5" aria-hidden="true" />
                                Historique ({a.history.length} pointage{a.history.length > 1 ? "s" : ""})
                              </summary>
                              <ol className="mt-2 flex flex-col gap-1 border-l border-gray-200 pl-3">
                                {a.history.map((r) => (
                                  <li key={`r${r.id}`} className={r.supersededAt ? "line-through decoration-gray-300" : ""}>
                                    {dateTime(r.recordedAt, tz)} · {recordLabel(r)}
                                    {r.recordedBy && ` · ${r.recordedBy}`}
                                    {r.correctionReason && <span className="no-underline"> · correction : « {r.correctionReason} »</span>}
                                  </li>
                                ))}
                                {a.claims
                                  .filter((c) => c.status !== "open")
                                  .map((c) => (
                                    <li key={`c${c.id}`}>
                                      Demande du {dateTime(c.createdAt, tz)} {c.status === "accepted" ? "acceptée" : "rejetée"}
                                      {c.resolvedBy && ` par ${c.resolvedBy}`}
                                      {c.resolutionNote && ` · « ${c.resolutionNote} »`}
                                    </li>
                                  ))}
                              </ol>
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              );
            })
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={action?.kind === "present"}
        title="Confirmer la participation ?"
        message={action?.kind === "present" && `${action.a.volunteer.name} a effectué la mission « ${action.slot.task.name} » en entier.`}
        confirmLabel="Confirmer"
        loading={record.isPending}
        onCancel={() => setAction(null)}
        onConfirm={async () => {
          if (action?.kind !== "present") return;
          const { a } = action;
          setAction(null);
          try {
            await record.mutateAsync({ assignmentId: a.id, input: { outcome: "present", expectedRecordId: a.current?.id ?? null } });
            notify(`Participation de ${a.volunteer.name} confirmée.`);
          } catch (e) {
            notify(
              getApiErrorCode(e) === "STALE_ATTENDANCE"
                ? "Un autre membre de l'équipe vient de pointer cette mission : les données ont été rechargées."
                : getApiErrorMessage(e, "Le pointage n'a pas pu être enregistré."),
              "error",
            );
          }
        }}
      />
      {action?.kind === "record" && (
        <RecordAttendanceModal
          assignment={action.a}
          slot={action.slot}
          tz={tz}
          initialOutcome={action.outcome}
          onClose={() => setAction(null)}
          onDone={(text) => notify(text)}
        />
      )}
      {profile && (
        <VolunteerProfileModal
          eventId={eventId}
          volunteerId={profile.id}
          name={profile.name}
          onClose={() => setProfile(null)}
        />
      )}
      {action?.kind === "resolve" && (
        <ResolveClaimModal
          claimId={action.claim.id}
          accepted={action.accepted}
          volunteer={action.a.volunteer.name}
          onClose={() => setAction(null)}
          onDone={(text) => notify(text)}
        />
      )}
    </>
  );
};

export default EventAttendancePage;
