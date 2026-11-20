import type { ReactNode } from "react";
import { Clock, Users } from "lucide-react";
import Badge from "../ui/Badge";
import { SLOT_AVAILABILITY_META, TASK_PHASE_META } from "../../config/taskDisplay";
import type { Task, TaskSlot } from "../../interfaces/Task";
import PracticalInfoList from "../discovery/PracticalInfoList";
import { formatSlot } from "../../utils/event-time";

/** Ligne d'un créneau : horaires (fuseau de l'événement), places restantes, disponibilité. */
export const SlotRow = ({ slot, timezone, action }: { slot: TaskSlot; timezone: string; action?: ReactNode }) => {
  const meta = SLOT_AVAILABILITY_META[slot.availability];
  const ratio = slot.capacity > 0 ? Math.min(slot.assigned / slot.capacity, 1) : 0;
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 py-2">
      <span className="flex items-center gap-2 text-sm text-ink sm:w-64 shrink-0">
        <Clock className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
        {formatSlot(slot.start, slot.end, timezone)}
      </span>
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div
          className="h-1.5 flex-1 rounded-full bg-gray-100 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={slot.capacity}
          aria-valuenow={slot.assigned}
          aria-label="Bénévoles inscrits"
        >
          <div className="h-full bg-brand-500 rounded-full" style={{ width: `${ratio * 100}%` }} />
        </div>
        <span className="flex items-center gap-1 text-xs text-ink-muted whitespace-nowrap">
          <Users className="w-3.5 h-3.5" aria-hidden="true" />
          {slot.assigned}/{slot.capacity}
          {slot.availability === "open" && ` · ${slot.remaining} place${slot.remaining > 1 ? "s" : ""}`}
        </span>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {slot.waitlist > 0 && (
          <span className="text-xs text-ink-subtle whitespace-nowrap">{slot.waitlist} en attente</span>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

/** Tâche telle qu'affichée sur la fiche publique (lecture seule). */
const TaskPublicCard = ({
  task,
  timezone,
  slotAction,
}: {
  task: Task;
  timezone: string;
  /** Action du bénévole connecté sur un créneau (candidature, liste d'attente) */
  slotAction?: (slot: TaskSlot) => ReactNode;
}) => {
  const phase = TASK_PHASE_META[task.type];
  const slots = task.slots.filter((s) => s.status !== "cancelled" || task.status === "canceled");
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={phase.tone}>{phase.label}</Badge>
        <h3 className="text-base font-semibold text-ink">{task.name}</h3>
        {task.status === "canceled" && <Badge tone="danger">Annulée</Badge>}
        {/* Lot 6b : catégorie de mission (activité réalisée), distincte des compétences */}
        {task.categories?.map((c) => (
          <Badge key={c} tone="brand">
            {c}
          </Badge>
        ))}
      </div>
      {task.description && <p className="text-sm text-ink-muted whitespace-pre-line">{task.description}</p>}
      {task.address && (
        <p className="text-xs text-ink-muted">
          <Badge tone="info">Adresse spécifique</Badge>{" "}
          {[task.address.num, task.address.street, task.address.postal_code, task.address.city].filter(Boolean).join(" ")}
        </p>
      )}
      <PracticalInfoList info={task.practicalInfo} />
      {task.skills.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-ink-subtle">Compétences recherchées :</span>
          {task.skills.map((c) => (
            <Badge key={c} tone="neutral">
              {c}
            </Badge>
          ))}
        </div>
      )}
      <div className="divide-y divide-line">
        {slots.map((slot) => (
          <SlotRow key={slot.id} slot={slot} timezone={timezone} action={slotAction?.(slot)} />
        ))}
      </div>
    </li>
  );
};

export default TaskPublicCard;
