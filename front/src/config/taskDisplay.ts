import type { BadgeTone } from "../components/ui/Badge";
import type { SlotAvailability, TaskPhase } from "../interfaces/Task";

/** Phases d'une tâche par rapport à l'événement */
export const TASK_PHASE_META: Record<TaskPhase, { label: string; long: string; tone: BadgeTone }> = {
  before: { label: "Avant", long: "Avant l'événement (installation, préparation)", tone: "violet" },
  during: { label: "Pendant", long: "Pendant l'événement", tone: "brand" },
  after: { label: "Après", long: "Après l'événement (rangement, bilan)", tone: "info" },
};

export const TASK_PHASES: TaskPhase[] = ["before", "during", "after"];

/** Disponibilité d'un créneau, calculée par l'API */
export const SLOT_AVAILABILITY_META: Record<SlotAvailability, { label: string; tone: BadgeTone }> = {
  open: { label: "Places disponibles", tone: "brand" },
  full: { label: "Complet", tone: "warning" },
  closed: { label: "Fermé", tone: "neutral" },
  cancelled: { label: "Annulé", tone: "danger" },
  past: { label: "Terminé", tone: "neutral" },
};
