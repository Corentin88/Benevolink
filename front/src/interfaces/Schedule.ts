/** Jalon 3c : reports, reconfirmations et historique (contrat de l'API). */

export type ReconfirmationStatus = "pending" | "accepted" | "refused" | "expired" | "superseded" | "cancelled";
export type EngagementKind = "assignment" | "application";

export interface SlotMove {
    slotId: number;
    taskId: number;
    taskName: string;
    oldStart: string;
    oldEnd: string;
    newStart: string;
    newEnd: string;
}

export interface AffectedEngagement {
    kind: EngagementKind;
    id: number;
    userId: number;
    name: string;
    slotId: number;
    taskName: string;
    previousStart: string;
    previousEnd: string;
    /** null : annulation du créneau */
    proposedStart: string | null;
    proposedEnd: string | null;
    /** Le nouvel horaire chevauche une autre mission confirmée du bénévole */
    conflict: boolean;
}

/** Conséquences d'un report ou d'une annulation (aperçu si dryRun) */
export interface ScheduleImpact {
    dryRun: boolean;
    classification: "minor" | "important";
    slots: SlotMove[];
    affected: AffectedEngagement[];
    assignments: number;
    applications: number;
    conflicts: number;
}

interface ReconfirmationBase {
    id: number;
    status: ReconfirmationStatus;
    kind: EngagementKind;
    slotId: number;
    previousStart: string;
    previousEnd: string;
    proposedStart: string;
    proposedEnd: string;
    respondBefore: string;
    respondedAt: string | null;
    note: string | null;
    reason: string | null;
    createdAt: string;
}

/** Vue bénévole (GET /reconfirmations/mine) */
export interface MyReconfirmation extends ReconfirmationBase {
    event: { id: number; name: string | null; timezone: string };
    task: { id: number; name: string };
    conflict: boolean;
}

/** Vue organisateur (GET /event/:id/reconfirmations) */
export interface EventReconfirmation extends ReconfirmationBase {
    volunteer: { id: number; name: string };
    task: { id: number; name: string };
}

export interface EventReconfirmations {
    summary: Record<ReconfirmationStatus, number>;
    items: EventReconfirmation[];
}

export interface ScheduleChangeEntry {
    id: number;
    scope: "event" | "slot";
    kind: "dates" | "cancellation" | "closure" | "reopening";
    slotId: number | null;
    taskName: string | null;
    oldStart: string | null;
    oldEnd: string | null;
    newStart: string | null;
    newEnd: string | null;
    reason: string | null;
    requiresReconfirmation: boolean;
    at: string;
    by: string | null;
    reconfirmations: Record<ReconfirmationStatus, number>;
}

export interface EventHistory {
    statusHistory: { id: number; from: string | null; to: string; reason: string | null; at: string; by: string | null }[];
    scheduleChanges: ScheduleChangeEntry[];
}
