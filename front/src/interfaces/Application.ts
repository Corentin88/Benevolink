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
    attachment: { file_name: string; size: number; purged_at: string | null } | null;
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
