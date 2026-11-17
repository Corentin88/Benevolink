import type { BadgeTone } from "../components/ui/Badge";
import type { ApplicationState, AssignmentStatus, OfferStatus, WithdrawalStatus } from "../interfaces/Application";

/** États d'une candidature (vue bénévole). */
export const APPLICATION_STATE_META: Record<ApplicationState, { label: string; tone: BadgeTone }> = {
  in_progress: { label: "En attente de réponse", tone: "warning" },
  waitlisted: { label: "Liste d'attente", tone: "info" },
  accept: { label: "Acceptée", tone: "brand" },
  denied: { label: "Refusée", tone: "danger" },
  withdrawn: { label: "Retirée", tone: "neutral" },
  cancelled: { label: "Annulée", tone: "neutral" },
};

export const ASSIGNMENT_STATUS_META: Record<AssignmentStatus, { label: string; tone: BadgeTone }> = {
  active: { label: "Confirmée", tone: "brand" },
  change_pending: { label: "Nouvel horaire à confirmer", tone: "warning" },
  cancellation_requested: { label: "Annulation demandée", tone: "warning" },
  cancelled: { label: "Annulée", tone: "neutral" },
  completed: { label: "Réalisée", tone: "brand" },
  no_show: { label: "Absence", tone: "danger" },
};

export const WITHDRAWAL_STATUS_META: Record<WithdrawalStatus, { label: string; tone: BadgeTone }> = {
  not_required: { label: "Désistement libre", tone: "neutral" },
  pending_review: { label: "Motif en cours d'examen", tone: "warning" },
  justified: { label: "Motif accepté", tone: "brand" },
  unjustified: { label: "Motif non retenu", tone: "danger" },
};

export const OFFER_STATUS_META: Record<OfferStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Place proposée", tone: "brand" },
  accepted: { label: "Proposition acceptée", tone: "brand" },
  declined: { label: "Proposition refusée", tone: "neutral" },
  expired: { label: "Proposition expirée", tone: "warning" },
  cancelled: { label: "Proposition retirée", tone: "neutral" },
};

/** Résultat d'un pointage (lot 4c). */
export function attendanceMeta(
  outcome: "present" | "partial" | "absent",
  absence: "pending" | "justified" | "unjustified" | null,
): { label: string; tone: BadgeTone } {
  if (outcome === "present") return { label: "Participation effectuée", tone: "brand" };
  if (outcome === "partial") return { label: "Participation partielle", tone: "info" };
  if (absence === "justified") return { label: "Absence justifiée", tone: "neutral" };
  if (absence === "unjustified") return { label: "Absence injustifiée", tone: "danger" };
  return { label: "Absence à examiner", tone: "warning" };
}

export const formatMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);

/** Règle validée : désistement tardif à 48 h ou moins du début du créneau. */
export const LATE_WITHDRAWAL_HOURS = 48;
export const ATTACHMENT_ACCEPT = "application/pdf,image/png,image/jpeg";
export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
