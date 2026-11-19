import type { ScanStatus } from "../utils/chat-files";
/** Suivi des participations (lot 4c). */

export type AttendanceOutcome = "present" | "partial" | "absent";
export type AbsenceStatus = "pending" | "justified" | "unjustified";
export type ClaimKind = "justification" | "correction";
export type ClaimStatus = "open" | "accepted" | "rejected";
export type SlotPhase = "upcoming" | "in_progress" | "finished";

export interface AttendanceRecord {
    id: number;
    outcome: AttendanceOutcome;
    absenceStatus: AbsenceStatus | null;
    minutesWorked: number | null;
    /** Observation de l'équipe, visible par le bénévole */
    note: string | null;
    recordedAt: string;
    recordedBy: string | null;
    correctionOfId: number | null;
    correctionReason: string | null;
    supersededAt: string | null;
}

export interface AttendanceClaim {
    id: number;
    recordId: number;
    kind: ClaimKind;
    message: string | null;
    status: ClaimStatus;
    createdAt: string;
    resolvedAt: string | null;
    resolvedBy: string | null;
    resolutionNote: string | null;
    attachment: {
        file_name: string;
        mime_type: string;
        size: number;
        purge_after: string;
        purged_at: string | null;
        scan_status?: ScanStatus;
    } | null;
}

export interface TrackedAssignment {
    id: number;
    status: string;
    assignedAt: string;
    volunteer: { id: number; name: string };
    current: AttendanceRecord | null;
    history: AttendanceRecord[];
    claims: AttendanceClaim[];
    openClaim: AttendanceClaim | null;
    /** Remplacement accepté à 48 h ou moins : bonus en attente / retenu / écarté */
    lateReplacement: "pending" | "confirmed" | "dismissed" | null;
}

export interface TrackedSlot {
    id: number;
    start: string;
    end: string;
    capacity: number;
    status: "open" | "closed" | "cancelled";
    phase: SlotPhase;
    task: { id: number; name: string };
    assignments: TrackedAssignment[];
}

export interface EventAttendance {
    event: { id: number; name: string | null; status: string; timezone: string };
    slots: TrackedSlot[];
    totals: { present: number; partial: number; absent: number; toRecord: number; openClaims: number };
}

export interface MyAttendance {
    assignmentId: number;
    current: AttendanceRecord;
    claims: AttendanceClaim[];
}

export interface RecordAttendanceInput {
    outcome: AttendanceOutcome;
    absenceStatus?: AbsenceStatus;
    minutesWorked?: number;
    /** Départ anticipé d'un remplaçant tardif : bonus retenu (true) ou écarté (false) */
    replacementBonus?: boolean;
    note?: string;
    expectedRecordId: number | null;
    correctionReason?: string;
}
