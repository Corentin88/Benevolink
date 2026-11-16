import type { BadgeTone } from "../components/ui/Badge";
import type { ReconfirmationStatus, ScheduleChangeEntry } from "../interfaces/Schedule";

/** Libellés et tons des réponses aux changements d'horaires (bénévole et organisateur). */
export const RECONFIRMATION_STATUS_META: Record<ReconfirmationStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "En attente de réponse", tone: "warning" },
  accepted: { label: "Accepté", tone: "brand" },
  refused: { label: "Refusé", tone: "danger" },
  expired: { label: "Sans réponse (expiré)", tone: "neutral" },
  superseded: { label: "Remplacé par un nouvel horaire", tone: "neutral" },
  cancelled: { label: "Créneau ou événement annulé", tone: "neutral" },
};

export const SCHEDULE_CHANGE_KIND_LABEL: Record<ScheduleChangeEntry["kind"], string> = {
  dates: "Nouvelles dates",
  cancellation: "Créneau annulé",
  closure: "Inscriptions fermées",
  reopening: "Inscriptions rouvertes",
};

export const EVENT_STATUS_LABEL: Record<string, string> = {
  draft: "Brouillon",
  published: "Publié",
  in_progress: "En cours",
  end: "Terminé",
  cancelled: "Annulé",
};
