import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AttendanceApi } from "../api/Attendance.api";
import { useAuthStore } from "../../store/auth.store";
import type { ClaimKind, RecordAttendanceInput } from "../../interfaces/Attendance";

/** Clés rafraîchies après un pointage ou une demande. */
const KEY_ROOTS = ["attendance", "applications", "event"];

export function useEventAttendance(eventId: number, enabled = true) {
    return useQuery({
        queryKey: ["attendance", "event", eventId],
        queryFn: () => AttendanceApi.event(eventId),
        enabled: enabled && eventId > 0,
        retry: false,
        refetchInterval: 60_000,
    });
}

export function useMyAttendance(enabled = true) {
    const userId = useAuthStore((state) => state.user?.id);
    return useQuery({
        queryKey: ["attendance", "mine", userId],
        queryFn: () => AttendanceApi.mine(),
        enabled: enabled && !!userId,
        retry: false,
    });
}

export function useAttendanceActions() {
    const queryClient = useQueryClient();
    const options = {
        onSettled: () =>
            queryClient.invalidateQueries({
                predicate: (query) => KEY_ROOTS.includes(String(query.queryKey[0])),
            }),
    };
    return {
        record: useMutation({
            mutationFn: (v: { assignmentId: number; input: RecordAttendanceInput }) =>
                AttendanceApi.record(v.assignmentId, v.input),
            ...options,
        }),
        resolveClaim: useMutation({
            mutationFn: (v: { claimId: number; accepted: boolean; note?: string }) =>
                AttendanceApi.resolveClaim(v.claimId, { accepted: v.accepted, note: v.note || undefined }),
            ...options,
        }),
        createClaim: useMutation({
            mutationFn: async (v: { assignmentId: number; kind: ClaimKind; message: string; file?: File | null }) => {
                const claim = await AttendanceApi.createClaim(v.assignmentId, { kind: v.kind, message: v.message });
                // La demande est enregistrée même si l'envoi du justificatif échoue : erreur distincte
                if (v.file) {
                    try {
                        await AttendanceApi.uploadClaimAttachment(claim.id, v.file);
                    } catch (error) {
                        throw Object.assign(new Error("ATTACHMENT_FAILED"), { cause: error, claim });
                    }
                }
                return claim;
            },
            ...options,
        }),
    };
}
