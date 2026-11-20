import type { ScanStatus } from "../utils/chat-files";
import type { BadgeHighlight, ReputationSummary } from "./Engagement";
/** Lot 4a : candidatures, liste d'attente, désistements (contrat de l'API). */

export type ApplicationState = "in_progress" | "waitlisted" | "accept" | "denied" | "withdrawn" | "cancelled";
export type AssignmentStatus =
  | "active"
  | "change_pending"
  | "cancellation_requested"
  | "cancelled"
  | "completed"
  | "no_show";
export type OfferStatus = "pending" | "accepted" | "declined" | "expired" | "cancelled";
export type WithdrawalStatus = "not_required" | "pending_review" | "justified" | "unjustified";

export interface MissionSlot {
    id: number;
    start: string;
    end: string;
    status: "open" | "closed" | "cancelled";
    task: { id: number; name: string };
    event: { id: number; name: string | null; status: string; timezone: string };
}

export interface WaitlistOffer {
    id: number;
    status: OfferStatus;
    offered_at: string;
    expires_at: string;
    responded_at: string | null;
}

export interface MyApplication {
    id: number;
    state: ApplicationState;
    message: string | null;
    created_at: string;
    waitlisted_at: string | null;
    decided_at: string | null;
    /** Motif communiqué par l'organisateur (refus) */
    decision_note?: string | null;
    withdrawn_at: string | null;
    slot_id: number;
    slot: MissionSlot;
    waitlistPosition: number | null;
    offer: WaitlistOffer | null;
}

export interface Withdrawal {
    id: number;
    late: boolean;
    hours_before: number;
    status: WithdrawalStatus;
    reason: string | null;
    review_note: string | null;
    withdrawn_at: string;
    attachment: { file_name: string; size: number; purged_at: string | null; scan_status?: ScanStatus } | null;
}

export interface MyAssignment {
    id: number;
    status: AssignmentStatus;
    created_at: string;
    cancelled_at: string | null;
    cancel_reason: string | null;
    slot: MissionSlot;
    withdrawal: Withdrawal | null;
    pendingReconfirmationId: number | null;
}

export interface MyApplications {
    applications: MyApplication[];
    assignments: MyAssignment[];
}

// ---------------------------------------------------------------------------------------------
// Gestion par l'équipe de l'association (lot 4b)
// ---------------------------------------------------------------------------------------------

export interface ManagedSlot {
    id: number;
    start: string;
    end: string;
    capacity: number;
    status: "open" | "closed" | "cancelled";
    /** `categories` : catégorie(s) de mission, identifiants stables du catalogue (lot 6d.3) */
    task: { id: number; name: string; categories: string[] };
    /** Places occupées par des affectations */
    held: number;
    /** Places réservées par des propositions en attente de réponse */
    offered: number;
    free: number;
}

export interface ManagedOffer {
    id: number;
    status: OfferStatus;
    offered_at: string;
    expires_at: string;
    responded_at: string | null;
}

export interface ApplicationBlocker {
    code: string;
    message: string;
}

export interface ManagedApplication {
    id: number;
    slotId: number;
    state: ApplicationState;
    message: string | null;
    createdAt: string;
    waitlistedAt: string | null;
    waitlistPosition: number | null;
    decidedAt: string | null;
    decidedBy: string | null;
    decisionNote: string | null;
    withdrawnAt: string | null;
    volunteer: {
        id: number;
        name: string;
        emailVerified: boolean;
        skills: string[];
        /** Karma (nombre seul) ; null : compte supprimé */
        karma: number | null;
        /** Agrégat des avis publiés reçus */
        reviews: ReputationSummary | null;
        /** Repères de la mission : participations validées, badges utiles (lot 6d.3) */
        experience: { realizedEvents: number; badges: BadgeHighlight[] };
    };
    offers: ManagedOffer[];
    /** Raisons indicatives empêchant l'acceptation (l'API recontrôle toujours) */
    blockers: ApplicationBlocker[];
}

export interface EventApplications {
    event: { id: number; name: string | null; status: string; timezone: string };
    /** Bornes du karma fournies par l'API (lot 6e) */
    karmaScale: { initial: number; min: number; max: number };
    slots: ManagedSlot[];
    applications: ManagedApplication[];
}

export interface ManagedWithdrawal {
    id: number;
    withdrawnAt: string;
    hoursBefore: number;
    late: boolean;
    reason: string | null;
    status: WithdrawalStatus;
    reviewedAt: string | null;
    reviewedBy: string | null;
    reviewNote: string | null;
    penaltyApplicable: boolean | null;
    karmaStatus: "pending" | "confirmed" | "dismissed" | null;
    slot: { id: number; start: string; end: string; task: { id: number; name: string } };
    volunteer: { id: number; name: string };
    attachment: {
        file_name: string;
        mime_type: string;
        size: number;
        created_at: string;
        purge_after: string;
        purged_at: string | null;
        scan_status?: ScanStatus;
    } | null;
}
