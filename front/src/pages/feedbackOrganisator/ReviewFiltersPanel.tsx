import type { FeedbackNotification } from "../../interfaces/Feedback";
import { formatMissionWhen } from "../../utils/discovery-format";
import type { BoardFilters, BoardStatusFilter, MissionOption } from "../../utils/review-board";
import type { Mode } from "./useReviewBoard";
import { selectClasses } from "./review-ui";

interface Props {
  eventId: number;
  eventName: string;
  eventOptions: FeedbackNotification[];
  options: MissionOption[];
  selectedTask: MissionOption | null;
  filters: BoardFilters;
  setFilters: (update: (f: BoardFilters) => BoardFilters) => void;
  mode: Mode;
  /** Récapitulatif collectif ouvert : le groupe ne change plus sous les yeux de l'utilisateur */
  groupLocked: boolean;
  progress: { done: number; total: number; todo: number };
  onChangeEvent: (value: string) => void;
}

/** Choix de l'événement, filtres mission / créneau / état et progression des évaluations. */
export default function ReviewFiltersPanel({
  eventId: id,
  eventName,
  eventOptions,
  options,
  selectedTask,
  filters,
  setFilters,
  mode,
  groupLocked,
  progress,
  onChangeEvent,
}: Props) {
  return (
    <section aria-label="Choix et filtres" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
      {eventOptions.length > 1 && (
        <div>
          <label htmlFor="review-event" className="block text-sm font-medium text-ink mb-1">
            Événement
          </label>
          <select id="review-event" className={selectClasses} value={id} onChange={(e) => onChangeEvent(e.target.value)}>
            {!eventOptions.some((e) => e.eventId === id) && <option value={id}>{eventName}</option>}
            {eventOptions.map((e) => (
              <option key={e.eventId} value={e.eventId}>
                {e.eventName}
                {e.feedbackMissing > 0 ? ` (${e.feedbackMissing} à évaluer)` : ""}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="review-task" className="block text-sm font-medium text-ink mb-1">
            Mission
          </label>
          <select
            id="review-task"
            className={selectClasses}
            value={filters.taskId ?? ""}
            disabled={groupLocked}
            onChange={(e) => setFilters((f) => ({ ...f, taskId: e.target.value ? Number(e.target.value) : null, slotId: null }))}
            data-cy="review-filter-task"
          >
            <option value="">Toutes les missions</option>
            {options.map((o) => (
              <option key={o.taskId} value={o.taskId}>
                {o.taskName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="review-slot" className="block text-sm font-medium text-ink mb-1">
            Créneau
          </label>
          <select
            id="review-slot"
            className={selectClasses}
            value={filters.slotId ?? ""}
            disabled={!selectedTask || selectedTask.slots.length === 0 || groupLocked}
            onChange={(e) => setFilters((f) => ({ ...f, slotId: e.target.value ? Number(e.target.value) : null }))}
          >
            <option value="">{selectedTask ? "Tous les créneaux" : "Choisir d'abord une mission"}</option>
            {selectedTask?.slots.map((s) => (
              <option key={s.slotId} value={s.slotId}>
                {formatMissionWhen(s.start, s.end)}
              </option>
            ))}
          </select>
        </div>
        <div className={mode === "collective" ? "hidden" : undefined}>
          <label htmlFor="review-status" className="block text-sm font-medium text-ink mb-1">
            État
          </label>
          <select
            id="review-status"
            className={selectClasses}
            value={filters.status}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as BoardStatusFilter }))}
            data-cy="review-filter-status"
          >
            <option value="all">Tous</option>
            <option value="todo">À évaluer</option>
            <option value="saved">Enregistrées, modifiables</option>
            <option value="closed">Publiées ou closes</option>
          </select>
        </div>
      </div>

      {progress.total > 0 && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <label htmlFor="review-progress" className="font-medium text-ink" data-cy="review-progress">
              {progress.done} / {progress.total} bénévole{progress.total > 1 ? "s" : ""} évalué{progress.done > 1 ? "s" : ""}
            </label>
            <span className="text-ink-muted">
              {progress.todo > 0 ? `${progress.todo} restant${progress.todo > 1 ? "s" : ""} à évaluer` : "Aucune évaluation restant à effectuer"}
            </span>
          </div>
          <progress id="review-progress" className="progress progress-success mt-1 w-full" value={progress.done} max={progress.total} />
        </div>
      )}
    </section>
  );
}
