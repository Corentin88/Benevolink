import { useState } from "react";
import { Link, useParams } from "react-router";
import { useCategoryLabel } from "../../services/hooks/use-mission-category.service";
import { Ban, CalendarClock, ClipboardList, ListPlus, Lock, LockOpen, Pencil, Plus, Trash2, Users } from "lucide-react";
import EventManageNav from "../../components/events/EventManageNav";
import PageHeader from "../../components/Header";
import EventStatusBadge from "../../components/events/EventStatusBadge";
import { SlotRow } from "../../components/tasks/TaskPublicCard";
import { SlotEditorModal, TaskEditorModal } from "../../components/tasks/TaskEditors";
import { CancelSlotModal, RescheduleEventModal, RescheduleSlotModal } from "../../components/schedule/ScheduleModals";
import { ReconfirmationPanel, ScheduleHistoryPanel } from "../../components/schedule/OrganizerPanels";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import LoadingState from "../../components/ui/LoadingState";
import UiEmptyState from "../../components/ui/EmptyState";
import { buttonClasses } from "../../components/ui/button.styles";
import { TASK_PHASE_META, TASK_PHASES } from "../../config/taskDisplay";
import type { Task, TaskSlot } from "../../interfaces/Task";
import type { ScheduleImpact } from "../../interfaces/Schedule";
import { useOneEvent } from "../../services/hooks/use-event.service";
import { useTaskMutations } from "../../services/hooks/use-task.service";
import { useTablePreset } from "../../services/hooks/use-task_preset.service";
import { getApiErrorCode, getApiErrorMessage } from "../../services/utils/api-error";
import { hasCapability } from "../../utils/event-capabilities";
import { DEFAULT_EVENT_TIMEZONE, isoToZonedInput } from "../../utils/event-time";

type Editor =
  | { kind: "task"; task?: Task }
  | { kind: "slot"; task: Task; slot?: TaskSlot }
  | null;

/** Changements importants : aperçu des conséquences puis confirmation (jalon 3c) */
type ScheduleAction =
  | { kind: "slot"; task: Task; slot: TaskSlot }
  | { kind: "cancelSlot"; task: Task; slot: TaskSlot }
  | { kind: "event" }
  | null;

/** Message de fin d'un report / d'une annulation, à partir des conséquences réelles. */
function impactNotice(impact: ScheduleImpact, mode: "reschedule" | "cancel") {
  const n = impact.affected.length;
  if (mode === "cancel")
    return n === 0 ? "Créneau annulé." : `Créneau annulé : ${n} engagement${n > 1 ? "s annulés" : " annulé"}, bénévoles informés.`;
  return n === 0
    ? "Nouveaux horaires enregistrés (modification mineure)."
    : `Nouveaux horaires enregistrés : ${n} bénévole${n > 1 ? "s doivent" : " doit"} reconfirmer.`;
}

type Pending =
  | { kind: "deleteTask"; task: Task }
  | { kind: "deleteSlot"; slot: TaskSlot }
  | null;

/**
 * Gestion des tâches et créneaux d'un événement (/event/:id/taches) : tâches regroupées par
 * phase, créneaux personnalisables, besoins et places restantes issus des affectations réelles.
 */
const EventTasksPage = () => {
  const categoryLabel = useCategoryLabel();
  const params = useParams();
  const eventId = Number(params.id);
  const { data: event, isLoading, isError } = useOneEvent(Number.isInteger(eventId) ? eventId : 0);
  const { data: presets = [] } = useTablePreset();
  const m = useTaskMutations();
  const [editor, setEditor] = useState<Editor>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [scheduleAction, setScheduleAction] = useState<ScheduleAction>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const run = async (action: () => Promise<unknown>, success: string) => {
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
    } catch (e) {
      // Version périmée : la fiche est rechargée automatiquement (onSettled)
      setError(
        getApiErrorCode(e) === "STALE_VERSION"
          ? "Cet élément venait d'être modifié par un autre membre de l'équipe : les données ont été rechargées, recommencez."
          : getApiErrorMessage(e, "L'opération a échoué."),
      );
    }
  };

  if (isLoading) return <LoadingState label="Chargement des tâches…" className="py-10" />;
  if (isError || !event)
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>Événement introuvable ou inaccessible.</Alert>
      </div>
    );
  // Membre de l'association ou délégué (co-organisateur) avec la capacité « missions » ; l'API revérifie chaque action
  if (!hasCapability(event, "tasks"))
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Alert>Vous ne gérez pas les missions de cet événement.</Alert>
      </div>
    );

  const tz = event.timezone ?? DEFAULT_EVENT_TIMEZONE;
  const tasks = (event.task ?? []) as Task[];
  const readOnly = event.status === "end" || event.status === "cancelled";
  const isDraft = event.status === "draft";
  /**
   * Créneau modifiable avec reconfirmation : événement publié ou en cours, créneau ni annulé ni
   * terminé (l'API refuse aussi un créneau déjà commencé, avec un message explicite).
   */
  const canReschedule = (slot: TaskSlot) =>
    !readOnly && !isDraft && slot.status !== "cancelled" && slot.availability !== "past";
  const defaultDate = event.start ? isoToZonedInput(event.start, tz).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const totalCapacity = tasks.reduce((sum, t) => sum + t.number_of_volunteer, 0);
  const totalAssigned = tasks.reduce((sum, t) => sum + t._count.task_assign, 0);

  return (
    <>
      <PageHeader
        title="Tâches et créneaux"
        subtitle={event.name || "Brouillon sans titre"}
        maxWidth="max-w-5xl"
        backButton={{ fallbackTo: `/event/${event.id}`, label: "Fiche de l'événement" }}
      />
      <div className="px-4 py-6 sm:py-8">
        <div className="max-w-5xl mx-auto flex flex-col gap-6">
          <EventManageNav eventId={event.id} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
              <EventStatusBadge status={event.status} />
              <span className="flex items-center gap-1.5">
                <Users className="w-4 h-4" aria-hidden="true" />
                {totalAssigned} / {totalCapacity} bénévoles · {tasks.length} tâche{tasks.length > 1 ? "s" : ""}
              </span>
              <span>Heure locale : {tz}</span>
            </div>
            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                {event.status === "published" && event.start && event.end && (
                  <Button
                    variant="secondary"
                    icon={<CalendarClock className="w-4 h-4" />}
                    onClick={() => setScheduleAction({ kind: "event" })}
                  >
                    Reporter l'événement
                  </Button>
                )}
                <Button icon={<ListPlus className="w-4 h-4" />} onClick={() => setEditor({ kind: "task" })}>
                  Ajouter une tâche
                </Button>
              </div>
            )}
            {!isDraft && hasCapability(event, "applications") && (
              <Link to={`/event/${event.id}/candidatures`} className={buttonClasses({ variant: "secondary" })}>
                <ClipboardList className="w-4 h-4" aria-hidden="true" />
                Candidatures
              </Link>
            )}
          </div>

          {readOnly && (
            <Alert tone="info">
              Cet événement est {event.status === "cancelled" ? "annulé" : "clôturé"} : ses tâches et créneaux sont en
              lecture seule.
            </Alert>
          )}
          {(event.pendingReconfirmations ?? 0) > 0 && (
            <Alert tone="warning">
              {event.pendingReconfirmations} bénévole{(event.pendingReconfirmations ?? 0) > 1 ? "s n'ont" : " n'a"} pas
              encore répondu à un changement d'horaire : voir « Reconfirmations » ci-dessous.
            </Alert>
          )}
          {notice && <Alert tone="success">{notice}</Alert>}
          {error && <Alert>{error}</Alert>}

          {tasks.length === 0 ? (
            <UiEmptyState
              title="Aucune tâche"
              description="Définissez les besoins de l'événement : installation, accueil, buvette, rangement… avec un ou plusieurs créneaux chacun."
              hint="Au moins une tâche avec un créneau est nécessaire pour publier."
            />
          ) : (
            TASK_PHASES.map((phase) => {
              const group = tasks.filter((t) => t.type === phase);
              if (group.length === 0) return null;
              const meta = TASK_PHASE_META[phase];
              return (
                <section key={phase} aria-labelledby={`phase-${phase}`} className="flex flex-col gap-3">
                  <h2 id={`phase-${phase}`} className="flex items-center gap-2 text-lg font-semibold text-ink">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    <span className="text-sm font-normal text-ink-muted">{meta.long}</span>
                  </h2>
                  {group.map((task) => (
                    <Card key={task.id} as="article" className="flex flex-col gap-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-ink">{task.name}</h3>
                          <p className="text-sm text-ink-muted whitespace-pre-line">{task.description}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-2">
                            {task.categories.length > 0 ? (
                              task.categories.map((c) => (
                                <Badge key={c} tone="brand">
                                  {categoryLabel(c)}
                                </Badge>
                              ))
                            ) : (
                              !readOnly && <Badge tone="warning">Catégorie à choisir</Badge>
                            )}
                            {task.skills.map((c) => (
                              <Badge key={c}>{c}</Badge>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-ink-muted">
                          <Users className="w-4 h-4" aria-hidden="true" />
                          {task._count.task_assign} / {task.number_of_volunteer}
                        </div>
                      </div>

                      <div className="divide-y divide-line border-t border-line">
                        {task.slots.map((slot) => (
                          <div key={slot.id} className="flex flex-col lg:flex-row lg:items-center gap-1 lg:gap-3">
                            <div className="flex-1 min-w-0">
                              <SlotRow slot={slot} timezone={tz} />
                            </div>
                            {!readOnly && slot.status !== "cancelled" && (
                              <div className="flex gap-1 pb-2 lg:pb-0">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon={<Pencil className="w-3.5 h-3.5" />}
                                  onClick={() => setEditor({ kind: "slot", task, slot })}
                                >
                                  Modifier
                                </Button>
                                {canReschedule(slot) && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    icon={<CalendarClock className="w-3.5 h-3.5" />}
                                    onClick={() => setScheduleAction({ kind: "slot", task, slot })}
                                  >
                                    Nouvel horaire
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon={slot.status === "open" ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
                                  onClick={() =>
                                    run(
                                      () =>
                                        m.updateSlot.mutateAsync([
                                          slot.id,
                                          { status: slot.status === "open" ? "closed" : "open", version: slot.version },
                                        ]),
                                      slot.status === "open" ? "Créneau fermé." : "Créneau rouvert.",
                                    )
                                  }
                                >
                                  {slot.status === "open" ? "Fermer" : "Rouvrir"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon={<Trash2 className="w-3.5 h-3.5" />}
                                  aria-label="Supprimer le créneau"
                                  disabled={slot.assigned > 0 || task.slots.length === 1}
                                  title={
                                    slot.assigned > 0
                                      ? "Des bénévoles sont inscrits : fermez plutôt le créneau"
                                      : task.slots.length === 1
                                        ? "Une tâche garde au moins un créneau"
                                        : undefined
                                  }
                                  onClick={() => setPending({ kind: "deleteSlot", slot })}
                                />
                                {canReschedule(slot) && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    icon={<Ban className="w-3.5 h-3.5" />}
                                    aria-label="Annuler le créneau"
                                    title="Annuler le créneau (bénévoles informés)"
                                    onClick={() => setScheduleAction({ kind: "cancelSlot", task, slot })}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {!readOnly && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Plus className="w-3.5 h-3.5" />}
                            onClick={() => setEditor({ kind: "slot", task })}
                          >
                            Ajouter un créneau
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Pencil className="w-3.5 h-3.5" />}
                            onClick={() => setEditor({ kind: "task", task })}
                          >
                            Modifier la tâche
                          </Button>
                          <Button
                            size="sm"
                            variant="danger-soft"
                            icon={<Trash2 className="w-3.5 h-3.5" />}
                            disabled={task._count.task_assign > 0}
                            title={task._count.task_assign > 0 ? "Des bénévoles sont inscrits à cette tâche" : undefined}
                            onClick={() => setPending({ kind: "deleteTask", task })}
                          >
                            Supprimer
                          </Button>
                        </div>
                      )}
                    </Card>
                  ))}
                </section>
              );
            })
          )}

          {!isDraft && (
            <>
              <ReconfirmationPanel eventId={event.id} timezone={tz} />
              <ScheduleHistoryPanel eventId={event.id} timezone={tz} />
            </>
          )}

          <div className="flex justify-end">
            <Link to={`/event/${event.id}`} className={buttonClasses({ variant: "secondary" })}>
              {event.status === "draft" ? "Prévisualiser l'événement" : "Voir la fiche publique"}
            </Link>
          </div>
        </div>
      </div>

      {editor?.kind === "task" && (
        <TaskEditorModal
          isOpen
          task={editor.task}
          timezone={tz}
          defaultDate={defaultDate}
          presets={presets}
          categoryRequired={!isDraft}
          onClose={() => setEditor(null)}
          onSave={async (input, slots) => {
            if (editor.task) {
              await m.updateTask.mutateAsync([editor.task.id, { ...input, version: editor.task.version }]);
              setNotice("Tâche modifiée.");
            } else {
              await m.createTask.mutateAsync([event.id, { ...input, slots }]);
              setNotice("Tâche ajoutée.");
            }
          }}
        />
      )}
      {editor?.kind === "slot" && (
        <SlotEditorModal
          isOpen
          slot={editor.slot}
          timezone={tz}
          defaultDate={editor.task.slots.at(-1) ? isoToZonedInput(editor.task.slots.at(-1)!.start, tz).slice(0, 10) : defaultDate}
          onClose={() => setEditor(null)}
          onSave={async (input) => {
            if (editor.slot) {
              await m.updateSlot.mutateAsync([editor.slot.id, { ...input, version: editor.slot.version }]);
              setNotice("Créneau modifié.");
            } else {
              await m.addSlot.mutateAsync([
                editor.task.id,
                { start: input.start!, end: input.end!, capacity: input.capacity!, version: editor.task.version },
              ]);
              setNotice("Créneau ajouté.");
            }
          }}
        />
      )}

      {scheduleAction?.kind === "slot" && (
        <RescheduleSlotModal
          slot={scheduleAction.slot}
          taskName={scheduleAction.task.name}
          timezone={tz}
          onClose={() => setScheduleAction(null)}
          onDone={(impact) => setNotice(impactNotice(impact, "reschedule"))}
        />
      )}
      {scheduleAction?.kind === "cancelSlot" && (
        <CancelSlotModal
          slot={scheduleAction.slot}
          taskName={scheduleAction.task.name}
          timezone={tz}
          onClose={() => setScheduleAction(null)}
          onDone={(impact) => setNotice(impactNotice(impact, "cancel"))}
        />
      )}
      {scheduleAction?.kind === "event" && event.start && event.end && (
        <RescheduleEventModal
          event={{ id: event.id, start: new Date(event.start).toISOString(), end: new Date(event.end).toISOString(), timezone: tz }}
          onClose={() => setScheduleAction(null)}
          onDone={(impact) =>
            setNotice(
              `Événement reporté : ${impact.slots.length} créneau${impact.slots.length > 1 ? "x déplacés" : " déplacé"}${
                impact.affected.length > 0 ? `, ${impact.affected.length} bénévole(s) à reconfirmer` : ""
              }.`,
            )
          }
        />
      )}

      <ConfirmDialog
        isOpen={pending !== null}
        tone="danger"
        title={pending?.kind === "deleteTask" ? `Supprimer la tâche « ${pending.task.name} » ?` : "Supprimer ce créneau ?"}
        message={
          pending?.kind === "deleteTask"
            ? "La tâche et tous ses créneaux seront supprimés. Impossible si des bénévoles y sont inscrits ou candidats."
            : "Le créneau sera supprimé. Impossible s'il a des inscrits ou des candidatures : fermez-le plutôt."
        }
        confirmLabel="Supprimer"
        loading={m.deleteTask.isPending || m.deleteSlot.isPending}
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          const target = pending;
          setPending(null);
          if (target?.kind === "deleteTask")
            await run(() => m.deleteTask.mutateAsync([target.task.id, target.task.version]), "Tâche supprimée.");
          else if (target?.kind === "deleteSlot")
            await run(() => m.deleteSlot.mutateAsync([target.slot.id, target.slot.version]), "Créneau supprimé.");
        }}
      />
    </>
  );
};

export default EventTasksPage;
