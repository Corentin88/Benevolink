// Évaluations réciproques (lot 6c) — contrats de l'API `reviews`.
// L'ancien système (recommandation oui/non par tâche) est archivé côté serveur.

export type ReviewStatus = "pending" | "published" | "hidden" | "invalidated";

/** Critères de l'évaluation d'un bénévole par l'association (notes entières 1 à 5). */
export interface VolunteerCriteria {
  punctuality: number;
  communication: number;
  commitment: number;
}

export interface VolunteerReviewPayload extends VolunteerCriteria {
  comment?: string;
}

export interface ReviewResponse {
  id: number;
  body: string;
  version: number;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Évaluation vue par son auteur (l'équipe de l'association). */
export interface OwnReview {
  id: number;
  direction: "volunteer_review" | "organization_review";
  status: ReviewStatus;
  version: number;
  criteria: VolunteerCriteria;
  overall: number;
  comment: string | null;
  submittedAt: string;
  updatedAt: string;
  publishedAt: string | null;
  deadlineAt: string;
  response: ReviewResponse | { hidden: true } | null;
}

// Un bénévole dans la page d'évaluation (une ligne par bénévole et événement)
export interface FeedbackVolunteer {
  id: number;
  first_name: string;
  last_name: string;
  profil_picture: string | null;
  tasks: string[];
  /** Missions et créneaux non annulés (filtres de la vue d'évaluation) */
  missions?: { taskId: number; taskName: string; slotId: number | null; start: string | null; end: string | null }[];
  window: {
    id: number;
    openedAt: string;
    deadlineAt: string;
    eligible: boolean;
    revealedAt: string | null;
  };
  review: OwnReview | null;
  /** Le compte connecté est ce bénévole : aucune auto-évaluation (lot 6d.3) */
  isSelf: boolean;
  canSubmit: boolean;
  /** État explicite du dépôt par l'équipe (lot 6e) */
  state: import("./Engagement").SubmitState;
  canEdit: boolean;
}

// Ce que le backend retourne pour la page d'évaluation d'un événement
export interface FeedbackApiResponse {
  event: {
    id: number;
    name: string;
    end: string | null;
  };
  volunteers: FeedbackVolunteer[];
}

// « Évaluations à faire » (page /notifications de l'organisateur)
export interface FeedbackNotification {
  eventId: number;
  eventName: string;
  eventImage: string | null;
  organizationName: string | null;
  eventEnd: string;
  deadlineAt: string;
  /** Bénévoles éligibles (participation validée) */
  totalAssigned: number;
  feedbackDone: number;
  /** Évaluations encore possibles avant l'échéance */
  feedbackMissing: number;
  /** Évaluations non déposées dans le délai (lot 6d.3) */
  feedbackExpired: number;
  /** Évaluations déposées, pas encore révélées (publication différée) */
  awaitingReveal: number;
  organizationId: number | null;
  state: "to_do" | "done" | "expired";
}
