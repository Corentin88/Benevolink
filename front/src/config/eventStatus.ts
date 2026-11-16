import type { BadgeTone } from "../components/ui/Badge";
import type { EventStatus } from "../interfaces/Event";

/** Libellés et tons des statuts d'événement (BL-EVT-06). */
export const EVENT_STATUS_META: Record<EventStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: "Brouillon", tone: "neutral" },
  published: { label: "Publié", tone: "brand" },
  in_progress: { label: "En cours", tone: "info" },
  end: { label: "Clôturé", tone: "violet" },
  cancelled: { label: "Annulé", tone: "danger" },
};
