import { useId, useState } from "react";
import { Link } from "react-router";
import { Check, ClipboardList, LogOut, Paperclip, Undo2, X } from "lucide-react";
import PageHeader from "../../components/Header";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import ScanStatusBadge from "../../components/attachments/ScanStatusBadge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import FilterChips from "../../components/ui/FilterChips";
import LoadingState from "../../components/ui/LoadingState";
import Modal from "../../components/ui/Modal";
import UiEmptyState from "../../components/ui/EmptyState";
import { ModalBody, ModalFooter, ModalHeader } from "../../components/ui/ModalSections";
import { fieldClasses } from "../../components/tasks/TaskEditors";
import {
  APPLICATION_STATE_META,
  ASSIGNMENT_STATUS_META,
  ATTACHMENT_ACCEPT,
  ATTACHMENT_MAX_BYTES,
  LATE_WITHDRAWAL_HOURS,
  WITHDRAWAL_STATUS_META,
} from "../../config/applicationDisplay";
import type { MissionSlot, MyApplication, MyAssignment } from "../../interfaces/Application";
import { useApplicationActions, useMyApplications } from "../../services/hooks/use-application.service";
import { useMyAttendance } from "../../services/hooks/use-attendance.service";
import EventConversationLink from "../../components/chat/EventConversationLink";
import MissionAttendance from "../../components/attendance/MissionAttendance";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { formatEventDate, formatEventTime, formatSlot } from "../../utils/event-time";
import { awaitsAttendance, canWithdraw, classifyMyApplications, isDetachedFeedback, isOpenApplication } from "../../utils/my-applications";

type Tab = "current" | "history";
type Feedback = { key: string; tone: "success" | "error"; text: string } | null;

const SlotLine = ({ slot }: { slot: MissionSlot }) => (
  <div className="min-w-0">
    <Link to={`/event/${slot.event.id}`} className="font-semibold text-ink hover:underline">
      {slot.event.name ?? "Événement"}
    </Link>
    <p className="text-sm text-ink-muted">
      {slot.task.name} · {formatSlot(slot.start, slot.end, slot.event.timezone)}
    </p>
    <EventConversationLink eventId={slot.event.id} className="mt-1.5" />
  </div>
);

/**
 * « Mes candidatures » (lot 4a) : propositions de place à accepter, candidatures en attente ou
 * en liste d'attente, missions confirmées avec désistement, historique. Données réelles de l'API.
 */
const MyApplicationsPage = () => {
  const { data, isLoading, isError, error } = useMyApplications();
  const attendance = useMyAttendance();
  const [now] = useState(() => Date.now());
  const actions = useApplicationActions();
  const [tab, setTab] = useState<Tab>("current");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [withdrawApp, setWithdrawApp] = useState<MyApplication | null>(null);
  const [declineApp, setDeclineApp] = useState<MyApplication | null>(null);
  const [withdrawMission, setWithdrawMission] = useState<MyAssignment | null>(null);

  const run = async (key: string, action: () => Promise<unknown>, success: string) => {
    setFeedback(null);
    try {
      await action();
      setFeedback({ key, tone: "success", text: success });
    } catch (e) {
      setFeedback({ key, tone: "error", text: getApiErrorMessage(e, "L'opération a échoué.") });
    }
  };
  const feedbackFor = (key: string) =>
    feedback?.key === key ? (
      <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>
    ) : null;

  const applications = data?.applications ?? [];
  const assignments = data?.assignments ?? [];
  const { offers, openApps, missions, history } = classifyMyApplications(applications, assignments, now);
  const currentCount = offers.length + openApps.length + missions.length;

  return (
    <>
      <PageHeader
        title="Mes candidatures"
        subtitle="Candidatures, listes d'attente et missions"
        maxWidth="max-w-3xl"
        backButton={{ fallbackTo: "/", label: "Événements" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          {isLoading ? (
            <LoadingState label="Chargement…" className="py-10" />
          ) : isError ? (
            <Alert>{getApiErrorMessage(error, "Impossible de charger vos candidatures.")}</Alert>
          ) : applications.length === 0 && assignments.length === 0 ? (
            <UiEmptyState
              icon={<ClipboardList className="w-6 h-6" />}
              title="Aucune candidature"
              description="Choisissez un événement et candidatez au créneau qui vous convient."
              action={{ label: "Voir les événements", to: "/" }}
            />
          ) : (
            <>
              <FilterChips
                label="Afficher"
                options={[
                  { value: "current", label: "En cours", count: currentCount },
                  { value: "history", label: "Historique", count: history.length },
                ]}
                value={tab}
                onChange={setTab}
              />

              {/* Proposition traitée, candidature retirée ou mission quittée : la carte sort de la liste, son message s'affiche ici */}
              {feedback &&
                isDetachedFeedback(feedback.key, [
                  ...offers.map((a) => `o${a.id}`),
                  ...openApps.map((a) => `a${a.id}`),
                  ...missions.map((m) => `m${m.id}`),
                ]) && (
                  <Alert tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Alert>
                )}
              {tab === "current" && (
                <>
                  {currentCount === 0 && (
                    <p className="text-sm text-ink-muted">Rien en cours. Retrouvez vos anciennes démarches dans l'historique.</p>
                  )}

                  {offers.length > 0 && (
                    <section aria-labelledby="offers-title" className="flex flex-col gap-3">
                      <h2 id="offers-title" className="text-lg font-semibold text-ink">Places proposées</h2>
                      {offers.map((a) => (
                        <Card as="article" key={`o${a.id}`} className="flex flex-col gap-2 border-brand-200">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <SlotLine slot={a.slot} />
                            <Badge tone="brand">Place proposée</Badge>
                          </div>
                          <p className="text-sm text-ink-muted">
                            Une place s'est libérée. Elle vous est réservée jusqu'au{" "}
                            {formatEventDate(a.offer!.expires_at, a.slot.event.timezone)} à{" "}
                            {formatEventTime(a.offer!.expires_at, a.slot.event.timezone)}. Votre participation n'est
                            confirmée qu'après votre acceptation.
                          </p>
                          <p className="text-sm text-ink-muted">
                            Refuser cette place vous retire de la liste d'attente de ce créneau : aucune autre place ne
                            vous y sera proposée.
                          </p>
                          {feedbackFor(`o${a.id}`)}
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              icon={<Check className="w-4 h-4" />}
                              loading={actions.acceptOffer.isPending && actions.acceptOffer.variables === a.offer!.id}
                              onClick={() =>
                                run(`o${a.id}`, () => actions.acceptOffer.mutateAsync(a.offer!.id), "Place acceptée : votre mission est confirmée.")
                              }
                            >
                              Accepter la place
                            </Button>
                            <Button
                              size="sm"
                              variant="danger-soft"
                              icon={<X className="w-4 h-4" />}
                              disabled={actions.declineOffer.isPending}
                              onClick={() => setDeclineApp(a)}
                            >
                              Refuser et quitter la liste
                            </Button>
                          </div>
                        </Card>
                      ))}
                    </section>
                  )}

                  {openApps.length > 0 && (
                    <section aria-labelledby="apps-title" className="flex flex-col gap-3">
                      <h2 id="apps-title" className="text-lg font-semibold text-ink">Candidatures</h2>
                      {openApps.map((a) => (
                        <Card as="article" key={`a${a.id}`} className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <SlotLine slot={a.slot} />
                            <Badge tone={APPLICATION_STATE_META[a.state].tone} dot>
                              {APPLICATION_STATE_META[a.state].label}
                              {a.waitlistPosition ? ` · n°${a.waitlistPosition}` : ""}
                            </Badge>
                          </div>
                          <p className="text-xs text-ink-subtle">
                            {a.state === "waitlisted"
                              ? "Créneau complet : si une place se libère, elle pourra vous être proposée dans l'ordre d'inscription."
                              : "L'organisateur doit valider votre candidature : vous n'êtes pas encore affecté."}
                            {a.offer?.status === "expired" && " Une place vous a été proposée mais la proposition a expiré."}
                          </p>
                          {feedbackFor(`a${a.id}`)}
                          <div>
                            <Button size="sm" variant="ghost" icon={<Undo2 className="w-4 h-4" />} onClick={() => setWithdrawApp(a)}>
                              Retirer ma candidature
                            </Button>
                          </div>
                        </Card>
                      ))}
                    </section>
                  )}

                  {missions.length > 0 && (
                    <section aria-labelledby="missions-title" className="flex flex-col gap-3">
                      <h2 id="missions-title" className="text-lg font-semibold text-ink">Missions confirmées</h2>
                      {missions.map((m) => (
                        <Card as="article" key={`m${m.id}`} className="flex flex-col gap-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <SlotLine slot={m.slot} />
                            <Badge tone={ASSIGNMENT_STATUS_META[m.status].tone} dot>
                              {ASSIGNMENT_STATUS_META[m.status].label}
                            </Badge>
                          </div>
                          {new Date(m.slot.start).getTime() <= now && (
                            <p className="text-xs text-ink-subtle">
                              Mission en cours : pour tout empêchement, contactez l'équipe organisatrice.
                            </p>
                          )}
                          {m.pendingReconfirmationId && (
                            <Alert tone="warning">
                              L'horaire a changé : <Link to="/mes-reconfirmations" className="font-medium underline">confirmez ou refusez le nouvel horaire</Link>.
                            </Alert>
                          )}
                          {feedbackFor(`m${m.id}`)}
                          {/* Jamais après le début (l'API refuse aussi) */}
                          {canWithdraw(m, now) && (
                            <div>
                              <Button size="sm" variant="danger-soft" icon={<LogOut className="w-4 h-4" />} onClick={() => setWithdrawMission(m)}>
                                Me désister
                              </Button>
                            </div>
                          )}
                        </Card>
                      ))}
                    </section>
                  )}
                </>
              )}

              {tab === "history" && (
                <ul className="flex flex-col gap-3">
                  {history.map(({ kind, item }) => {
                    if (kind === "mission") {
                      const m = item;
                      return (
                        <Card as="li" key={`hm${m.id}`} className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <SlotLine slot={m.slot} />
                            {awaitsAttendance(m, now, !!attendance.data?.some((r) => r.assignmentId === m.id)) ? (
                              <Badge tone="warning">Mission · Participation à confirmer</Badge>
                            ) : (
                              <Badge tone={ASSIGNMENT_STATUS_META[m.status].tone}>Mission · {ASSIGNMENT_STATUS_META[m.status].label}</Badge>
                            )}
                          </div>
                          {m.cancel_reason && <p className="text-sm text-ink-muted">{m.cancel_reason}</p>}
                          <MissionAttendance
                            mission={m}
                            result={attendance.data?.find((r) => r.assignmentId === m.id)}
                          />
                          {m.withdrawal && (
                            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
                              <Badge tone={WITHDRAWAL_STATUS_META[m.withdrawal.status].tone}>
                                {WITHDRAWAL_STATUS_META[m.withdrawal.status].label}
                              </Badge>
                              {m.withdrawal.late && <span>Désistement à {m.withdrawal.hours_before} h du début</span>}
                              {m.withdrawal.attachment && (
                                <span className="inline-flex items-center gap-1">
                                  <Paperclip className="w-3 h-3" aria-hidden="true" />
                                  {m.withdrawal.attachment.purged_at ? "Justificatif supprimé (conservation écoulée)" : m.withdrawal.attachment.file_name}
                                  <ScanStatusBadge status={m.withdrawal.attachment.scan_status} />
                                </span>
                              )}
                              {m.withdrawal.review_note && <span>· « {m.withdrawal.review_note} »</span>}
                            </div>
                          )}
                        </Card>
                      );
                    }
                    const a = item;
                    return (
                      <Card as="li" key={`ha${a.id}`} className="flex flex-wrap items-start justify-between gap-2">
                        <SlotLine slot={a.slot} />
                        <Badge tone={APPLICATION_STATE_META[a.state].tone}>Candidature · {APPLICATION_STATE_META[a.state].label}</Badge>
                        {a.decision_note && <p className="text-sm text-ink-muted">Motif de l'organisateur : « {a.decision_note} »</p>}
                        {isOpenApplication(a) && (
                          <p className="w-full text-sm text-ink-muted">Créneau terminé ou annulé avant une décision : candidature sans suite.</p>
                        )}
                      </Card>
                    );
                  })}
                  {history.length === 0 && <p className="text-sm text-ink-muted">Aucun historique.</p>}
                </ul>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={withdrawApp !== null}
        title="Retirer cette candidature ?"
        message={
          withdrawApp?.state === "waitlisted"
            ? "Vous quitterez la liste d'attente de ce créneau et perdrez votre rang."
            : "L'organisateur ne pourra plus l'accepter. Vous pourrez candidater de nouveau plus tard si le créneau est encore ouvert."
        }
        confirmLabel="Retirer"
        tone="danger"
        loading={actions.withdrawApplication.isPending}
        onCancel={() => setWithdrawApp(null)}
        onConfirm={async () => {
          const target = withdrawApp!;
          setWithdrawApp(null);
          await run(`a${target.id}`, () => actions.withdrawApplication.mutateAsync(target.id), "Candidature retirée.");
        }}
      />

      <ConfirmDialog
        isOpen={declineApp !== null}
        title="Refuser la place proposée ?"
        message="Vous quitterez définitivement la liste d'attente de ce créneau et perdrez votre rang. La place sera proposée à une autre personne. Pour revenir, il faudra candidater de nouveau."
        confirmLabel="Refuser la place"
        tone="danger"
        loading={actions.declineOffer.isPending}
        onCancel={() => setDeclineApp(null)}
        onConfirm={async () => {
          const target = declineApp!;
          setDeclineApp(null);
          await run(
            `o${target.id}`,
            () => actions.declineOffer.mutateAsync(target.offer!.id),
            "Place refusée : vous avez quitté la liste d'attente de ce créneau.",
          );
        }}
      />

      {withdrawMission && (
        <WithdrawModal
          mission={withdrawMission}
          onClose={() => setWithdrawMission(null)}
          onDone={(text, tone) => setFeedback({ key: `m${withdrawMission.id}`, tone, text })}
        />
      )}
    </>
  );
};

/**
 * Désistement d'une mission : immédiat. Plus de 48 h avant : libre. 48 h ou moins : motif et
 * justificatif facultatifs, examinés par l'organisateur qui décide si une pénalité s'applique.
 */
const WithdrawModal = ({
  mission,
  onClose,
  onDone,
}: {
  mission: MyAssignment;
  onClose: () => void;
  onDone: (text: string, tone: "success" | "error") => void;
}) => {
  const titleId = useId();
  const { withdrawAssignment } = useApplicationActions();
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  // Instant de référence figé à l'ouverture (évaluation 48 h côté interface ; l'API tranche)
  const [openedAt] = useState(() => Date.now());
  const hours = Math.floor((new Date(mission.slot.start).getTime() - openedAt) / 3_600_000);
  const late = hours <= LATE_WITHDRAWAL_HOURS;
  const tz = mission.slot.event.timezone;

  const submit = async () => {
    setError("");
    if (file && file.size > ATTACHMENT_MAX_BYTES) return setError("Le justificatif dépasse 2 Mo.");
    try {
      const w = await withdrawAssignment.mutateAsync({ id: mission.id, reason: reason.trim() || undefined, file });
      onDone(
        w.late
          ? "Désistement enregistré : votre place est libérée. L'organisateur examinera votre motif."
          : "Désistement enregistré : votre place est libérée.",
        "success",
      );
      onClose();
    } catch (e) {
      if (e instanceof Error && e.message === "ATTACHMENT_FAILED") {
        onDone(
          `Désistement enregistré, mais le justificatif n'a pas pu être envoyé : ${getApiErrorMessage(e.cause, "réessayez plus tard")}.`,
          "error",
        );
        onClose();
        return;
      }
      setError(getApiErrorMessage(e, "Le désistement n'a pas pu être enregistré."));
    }
  };

  return (
    <Modal isOpen onClose={() => !withdrawAssignment.isPending && onClose()} labelledBy={titleId} size="md" flush>
      <ModalHeader
        titleId={titleId}
        title="Me désister de cette mission"
        subtitle={`${mission.slot.task.name} · ${formatSlot(mission.slot.start, mission.slot.end, tz)}`}
        onClose={onClose}
      />
      <ModalBody className="flex flex-col gap-3">
        {late ? (
          <Alert tone="warning">
            La mission commence dans {Math.max(hours, 0)} h (moins de {LATE_WITHDRAWAL_HOURS} h). Votre désistement est
            immédiat et votre place sera libérée. L'organisateur examinera votre motif et décidera si une pénalité de karma
            s'applique : indiquez la raison et joignez un justificatif si vous en avez un.
          </Alert>
        ) : (
          <Alert tone="info">
            Plus de {LATE_WITHDRAWAL_HOURS} h avant le début : désistement libre, sans pénalité. Votre place sera libérée
            immédiatement.
          </Alert>
        )}
        <label className="text-sm font-medium text-ink">
          Motif {late ? "(recommandé)" : "(facultatif)"}
          <textarea
            className={`${fieldClasses} mt-1 min-h-20 resize-y`}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {late && (
          <label className="text-sm font-medium text-ink">
            Justificatif (facultatif) — PDF, PNG ou JPEG, 2 Mo maximum
            <input
              type="file"
              accept={ATTACHMENT_ACCEPT}
              className={`${fieldClasses} mt-1`}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <span className="block text-xs text-ink-subtle mt-1 font-normal">
              Visible uniquement par vous et l'équipe de l'événement, supprimé après examen. N'envoyez que le nécessaire
              (pas de détail médical).
            </span>
          </label>
        )}
        {error && <Alert>{error}</Alert>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" fullWidth onClick={onClose} disabled={withdrawAssignment.isPending}>
          Retour
        </Button>
        <Button variant="danger" fullWidth loading={withdrawAssignment.isPending} onClick={submit}>
          Confirmer le désistement
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default MyApplicationsPage;
