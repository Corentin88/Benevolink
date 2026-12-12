// Espace « Mon engagement » (lot 6d.1) — contrats des API karma, badges et évaluations.
import type { ReviewResponse, ReviewStatus } from "./Feedback";

// ── Karma ──────────────────────────────────────────────────────────────────────────────

export interface KarmaScale {
  initial: number;
  min: number;
  max: number;
  version: number;
  /** Barème bénévole en vigueur (montants nominaux) */
  rules: {
    participation: number;
    lateReplacement: number;
    lateWithdrawal: number;
    noShow: number;
  };
}

export interface MyKarma {
  balance: number;
  updatedAt: string | null;
  scale: KarmaScale;
}

export type KarmaOrigin = "participation" | "late_replacement" | "missed_commitment" | "event_completed";

export interface KarmaEntry {
  id: number;
  origin: KarmaOrigin;
  /** grant : mouvement ; revoke : compensation d'un mouvement antérieur */
  operation: "grant" | "revoke";
  /** Sanction : `no_show` ou `late_withdrawal` ; null sinon */
  reason: string | null;
  amount: number;
  /** Écart de solde réellement produit (bornes [min, max]) */
  applied: number;
  balanceAfter: number;
  scaleVersion: number;
  createdAt: string;
  event: { id: number; name: string } | null;
}

export interface KarmaHistoryPage {
  items: KarmaEntry[];
  nextCursor: number | null;
}

// ── Badges ─────────────────────────────────────────────────────────────────────────────

export type BadgeFamily =
  | "volunteer_general"
  | "volunteer_category"
  | "volunteer_domain"
  | "organization_general"
  | "organization_domain"
  | "organization_mobilization";

export type BadgeCriterion =
  | "events"
  | "late_replacements"
  | "distinct_categories"
  | "distinct_domains"
  | "distinct_organizations"
  | string;

export type BadgeTier = "bronze" | "silver" | "gold";

export interface BadgeDefinition {
  code: string;
  name: string;
  description: string;
  /** Nom d'icône lucide (kebab-case) */
  icon: string;
  family: BadgeFamily;
  criterion: BadgeCriterion;
  /** Catégorie de mission ou domaine ; null pour un badge général */
  refKey: string | null;
  /** Libellé affiché de la référence (libellé corrigé de la catégorie, 6d.4) */
  refLabel?: string | null;
  threshold: number;
  tier: BadgeTier | null;
}

export interface EarnedBadge extends BadgeDefinition {
  /** Badge retiré du catalogue, acquis conservé */
  archived: boolean;
  firstAwardedAt: string;
  awardedAt: string;
}

export interface BadgeTrack {
  family: BadgeFamily;
  criterion: BadgeCriterion;
  refKey: string | null;
  refLabel?: string | null;
  /** Valeur actuelle du critère (faits validés) */
  current: number;
  best: BadgeDefinition | null;
  next: (BadgeDefinition & { remaining: number }) | null;
}

export interface MyBadges {
  earned: EarnedBadge[];
  progress: BadgeTrack[];
}

// ── Évaluations ────────────────────────────────────────────────────────────────────────

export interface OrganizationCriteria {
  organization: number;
  welcome: number;
  communication: number;
}

export interface OrganizationReviewPayload extends OrganizationCriteria {
  comment?: string;
}

/** Avis donné par le bénévole (vue de l'auteur, tout état). */
export interface GivenReview {
  id: number;
  direction: "organization_review";
  status: ReviewStatus;
  version: number;
  criteria: OrganizationCriteria;
  overall: number;
  comment: string | null;
  submittedAt: string;
  updatedAt: string;
  publishedAt: string | null;
  deadlineAt: string;
  response: ReviewResponse | { hidden: true } | null;
}

/** Avis reçu : contenu une fois publié ; masqué = état seul. */
export type ReceivedReview =
  | { id: number; direction: "volunteer_review"; status: "hidden" }
  | {
      id: number;
      direction: "volunteer_review";
      status: "published";
      criteria: { punctuality: number; communication: number; commitment: number };
      overall: number;
      comment: string | null;
      publishedAt: string;
      response: ReviewResponse | null;
    };

/** État explicite du dépôt (lot 6e), calculé par l'API ; ne dit rien de l'avis de l'autre partie. */
export type SubmitState = "can_submit" | "editable" | "submitted" | "expired" | "own_organization" | "self" | "not_eligible";

export interface ReviewWindowItem {
  windowId: number;
  event: { id: number; name: string; end: string | null };
  organization: { id: number; name: string };
  deadlineAt: string;
  eligible: boolean;
  given: GivenReview | null;
  received: ReceivedReview | null;
  canSubmit: boolean;
  canEdit: boolean;
  state: SubmitState;
}

export interface ReputationSummary {
  count: number;
  overall: number | null;
  criteria: Record<string, number | null>;
}

export interface MyReviewsPage {
  summary: ReputationSummary;
  /** Évaluations restant à déposer, toutes pages confondues (lot 6e) */
  toDoCount: number;
  items: ReviewWindowItem[];
  nextCursor: number | null;
}

export type ReportReason = "inaccurate" | "abusive" | "personal_data" | "discriminatory" | "other";

export interface MyReport {
  id: number;
  reviewId: number;
  responseId: number | null;
  reason: ReportReason;
  explanation: string | null;
  status: "open" | "rejected" | "upheld";
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ModerationDecision {
  target: "review" | "response";
  action: "hide" | "restore";
  reason: string;
  createdAt: string;
}

// ── Associations (lot 6d.2) ───────────────────────────────────────────────────────────

/** Synthèse publique `GET /club/:id/reputation` (visibilité de la fiche). */
export interface OrganizationReputation {
  organizationId: number;
  karma: { balance: number; scale: Pick<KarmaScale, "initial" | "min" | "max"> };
  /** Faits validés (mêmes règles que les badges) */
  stats: { realizedEvents: number; distinctVolunteers: number };
  badges: Omit<EarnedBadge, "firstAwardedAt">[];
  reviews: ReputationSummary;
}

export interface OrganizationKarma {
  organizationId: number;
  balance: number;
  updatedAt: string | null;
  scale: Omit<KarmaScale, "rules"> & { rules: { eventCompleted: number } };
}

export interface OrganizationBadges {
  organizationId: number;
  earned: EarnedBadge[];
  /** Équipe et admins seulement ; null pour le public */
  progress: BadgeTrack[] | null;
}

/** Avis publié reçu par une association (jamais d'auteur ni d'événement). */
export interface PublicOrganizationReview {
  id: number;
  criteria: OrganizationCriteria;
  overall: number;
  comment: string | null;
  /** « AAAA-MM » */
  publishedMonth: string | null;
  /** Public : réponse masquée = état seul ; équipe : contenu complet avec `hidden` */
  response: ReviewResponse | { hidden: true } | null;
  /** Équipe seulement : réponse possible (absente ou modifiable) */
  canRespond?: boolean;
}

export interface OrganizationReviewsPage {
  organizationId: number;
  summary: ReputationSummary;
  items: PublicOrganizationReview[];
  nextCursor: number | null;
}

export interface OrganizationModeration {
  organizationId: number;
  reports: (MyReport & { mine: boolean })[];
  decisions: (ModerationDecision & { id: number; reviewId: number })[];
  /** Pagination par curseur (lot 6e), une liste à la fois via `kind` */
  reportsNextCursor: number | null;
  decisionsNextCursor: number | null;
}

// ── Organisateur : réputation d'un bénévole (lot 6d.3) ────────────────────────────────

/** Badge compact d'un candidat (meilleur badge de participation, badges de la catégorie). */
export interface BadgeHighlight {
  code: string;
  name: string;
  refLabel?: string | null;
  icon: string;
  family: BadgeFamily;
  refKey: string | null;
  threshold: number;
  tier: BadgeTier | null;
}

/** `GET /event/:eventId/volunteers/:userId/profile` (équipe de l'événement). */
export interface VolunteerProfileInEvent {
  eventId: number;
  volunteer: {
    id: number;
    name: string;
    description: string | null;
    picture: string | null;
    skills: string[];
    domains: string[];
  };
  karma: { balance: number; scale: Pick<KarmaScale, "initial" | "min" | "max"> };
  stats: {
    realizedEvents: number;
    lateReplacements: number;
    distinctCategories: number;
    distinctDomains: number;
    distinctOrganizations: number;
  };
  badges: Omit<EarnedBadge, "firstAwardedAt">[];
  reviews: ReputationSummary;
}

export interface VolunteerReviewInEvent {
  id: number;
  criteria: { punctuality: number; communication: number; commitment: number };
  overall: number;
  comment: string | null;
  organization: { id: number; name: string };
  publishedMonth: string | null;
  /** Réponse du bénévole (masquée = état seul) */
  response: ReviewResponse | { hidden: true } | null;
}

export interface VolunteerReviewsInEventPage {
  volunteerId: number;
  summary: ReputationSummary;
  items: VolunteerReviewInEvent[];
  nextCursor: number | null;
}
