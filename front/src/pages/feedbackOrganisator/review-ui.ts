import type { FeedbackVolunteer, VolunteerCriteria, VolunteerReviewPayload } from "../../interfaces/Feedback";
import type { BadgeTone } from "../../components/ui/Badge";
import { formatMissionWhen } from "../../utils/discovery-format";
import type { BoardFilters, MissionOption, RatingKey, ReviewDraft } from "../../utils/review-board";

/**
 * Présentation commune de la page d'évaluation des bénévoles (cartes individuelles, parcours
 * collectif, filtres). Aucune règle métier : droits, fenêtre et révélation restent décidés par
 * l'API.
 */

export const CRITERIA: { key: RatingKey; label: string }[] = [
  { key: "punctuality", label: "Ponctualité" },
  { key: "communication", label: "Communication" },
  { key: "commitment", label: "Engagement" },
];
export const COMMENT_MAX = 1000;

export const selectClasses =
  "w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:bg-surface-muted disabled:text-ink-subtle";

export const fullName = (v: FeedbackVolunteer) => `${v.first_name} ${v.last_name}`.trim();

/** Badge d'état d'après l'état explicite de l'API (lot 6e), puis le statut de l'avis. */
export function statusOf(v: FeedbackVolunteer): { label: string; tone: BadgeTone } {
  if (v.state === "self") return { label: "Vous-même : pas d'auto-évaluation", tone: "neutral" };
  if (v.state === "not_eligible") return { label: "Participation non retenue", tone: "neutral" };
  const s = v.review?.status;
  if (s === "published") return { label: "Publiée", tone: "brand" };
  if (s === "hidden") return { label: "Masquée par la modération", tone: "danger" };
  if (s === "pending") return { label: v.canEdit ? "Enregistrée, en attente de révélation" : "Révélation en cours", tone: "info" };
  if (v.state === "expired") return { label: "Délai dépassé", tone: "neutral" };
  return { label: "À évaluer", tone: "warning" };
}

/** Brouillon initial d'une carte : l'avis déjà enregistré, sinon vide. */
export const savedDraft = (v: FeedbackVolunteer): ReviewDraft => ({ scores: { ...(v.review?.criteria ?? {}) }, comment: v.review?.comment ?? "" });

/** Corps envoyé à l'API (individuel comme collectif) : commentaire vide = absent. */
export const reviewPayload = (draft: ReviewDraft): VolunteerReviewPayload => ({
  ...(draft.scores as VolunteerCriteria),
  comment: draft.comment.trim() || undefined,
});

/** Libellé du groupe (récapitulatif) : événement complet, mission ou créneau. */
export function scopeOf(filters: BoardFilters, task: MissionOption | null): string {
  if (!task) return "tout l'événement";
  const slot = task.slots.find((sl) => sl.slotId === filters.slotId);
  return slot ? `${task.taskName}, créneau ${formatMissionWhen(slot.start, slot.end)}` : `mission ${task.taskName}`;
}

/** Amène la carte d'un bénévole à l'écran et place le focus sur son titre. */
export function focusReviewCard(volunteerId: number, behavior: ScrollBehavior = "auto") {
  const heading = document.querySelector<HTMLElement>(`[data-review-card="${volunteerId}"]`);
  heading?.scrollIntoView({ block: "start", behavior });
  heading?.focus({ preventScroll: true });
}
