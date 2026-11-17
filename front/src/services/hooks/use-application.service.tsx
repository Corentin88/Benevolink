import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApplicationApi } from "../api/Application.api";
import { useAuthStore } from "../../store/auth.store";

/** Clés rafraîchies après une candidature, un retrait ou un désistement (places, listes). */
const KEY_ROOTS = ["applications", "event", "events", "homePage", "page", "task", "reconfirmations"];

/** Candidatures et missions du bénévole connecté (toutes, ou celles d'un événement). */
export function useMyApplications(eventId?: number, enabled = true) {
    const userId = useAuthStore((state) => state.user?.id);
    return useQuery({
        queryKey: ["applications", "mine", userId, eventId ?? "all"],
        queryFn: () => ApplicationApi.mine(eventId),
        enabled: enabled && !!userId,
        retry: false,
    });
}

export function useApplicationActions() {
    const queryClient = useQueryClient();
    const refresh = () =>
        queryClient.invalidateQueries({
            predicate: (query) => KEY_ROOTS.includes(String(query.queryKey[0])),
        });
    const options = { onSettled: refresh };
    return {
        apply: useMutation({
            mutationFn: (v: { slotId: number; waitlist?: boolean; message?: string }) =>
                ApplicationApi.apply(v.slotId, { waitlist: v.waitlist, message: v.message }),
            ...options,
        }),
        withdrawApplication: useMutation({ mutationFn: (id: number) => ApplicationApi.withdrawApplication(id), ...options }),
        withdrawAssignment: useMutation({
            mutationFn: async (v: { id: number; reason?: string; file?: File | null }) => {
                const withdrawal = await ApplicationApi.withdrawAssignment(v.id, v.reason);
                // Le désistement est enregistré même si l'envoi du justificatif échoue : erreur distincte
                if (v.file && withdrawal.late) {
                    try {
                        await ApplicationApi.uploadAttachment(withdrawal.id, v.file);
                    } catch (error) {
                        throw Object.assign(new Error("ATTACHMENT_FAILED"), { cause: error, withdrawal });
                    }
                }
                return withdrawal;
            },
            ...options,
        }),
        uploadAttachment: useMutation({
            mutationFn: (v: { withdrawalId: number; file: File }) => ApplicationApi.uploadAttachment(v.withdrawalId, v.file),
            ...options,
        }),
        acceptOffer: useMutation({ mutationFn: (id: number) => ApplicationApi.acceptOffer(id), ...options }),
        declineOffer: useMutation({ mutationFn: (id: number) => ApplicationApi.declineOffer(id), ...options }),
    };
}
