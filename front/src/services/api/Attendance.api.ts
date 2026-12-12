import type {
    AttendanceClaim,
    AttendanceRecord,
    ClaimKind,
    EventAttendance,
    MyAttendance,
    RecordAttendanceInput,
} from "../../interfaces/Attendance";
import { unwrapBlobError } from "../utils/api-error";
import { api } from "../utils/axios-client";

/** Suivi des participations (lot 4c). */
export class AttendanceApi {
    static async event(eventId: number): Promise<EventAttendance> {
        const { data } = await api.get(`event/${eventId}/attendance`, { skipNotFoundRedirect: true });
        return data;
    }

    static async record(assignmentId: number, body: RecordAttendanceInput): Promise<AttendanceRecord> {
        const { data } = await api.post(`assignments/${assignmentId}/attendance`, body, { skipNotFoundRedirect: true });
        return data;
    }

    static async resolveClaim(claimId: number, body: { accepted: boolean; note?: string }): Promise<AttendanceClaim> {
        const { data } = await api.post(`attendance-claims/${claimId}/resolve`, body, { skipNotFoundRedirect: true });
        return data;
    }

    static async mine(): Promise<MyAttendance[]> {
        const { data } = await api.get("attendance/mine");
        return data;
    }

    static async createClaim(assignmentId: number, body: { kind: ClaimKind; message: string }): Promise<AttendanceClaim> {
        const { data } = await api.post(`assignments/${assignmentId}/attendance-claims`, body, { skipNotFoundRedirect: true });
        return data;
    }

    static async uploadClaimAttachment(claimId: number, file: File): Promise<AttendanceClaim> {
        const form = new FormData();
        form.append("file", file);
        const { data } = await api.post(`attendance-claims/${claimId}/attachment`, form, { skipNotFoundRedirect: true });
        return data;
    }

    /** Justificatif privé : récupéré avec la session puis enregistré localement (jamais d'URL publique). */
    static async downloadClaimAttachment(claimId: number, fileName: string) {
        const { data } = await api.get<Blob>(`attendance-claims/${claimId}/attachment`, {
            responseType: "blob",
            skipNotFoundRedirect: true,
        }).catch(unwrapBlobError);
        const url = URL.createObjectURL(data);
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
