import type { EventApplications, ManagedWithdrawal, MyApplications, Withdrawal } from "../../interfaces/Application";
import { unwrapBlobError } from "../utils/api-error";
import { api } from "../utils/axios-client";

/** Candidatures, liste d'attente et désistements du bénévole connecté (lot 4a). */
export class ApplicationApi {
    static async mine(eventId?: number): Promise<MyApplications> {
        const { data } = await api.get("applications/mine", { params: eventId ? { eventId } : undefined });
        return data;
    }

    static async apply(slotId: number, body: { waitlist?: boolean; message?: string }) {
        const { data } = await api.post(`task-slot/${slotId}/apply`, body, { skipNotFoundRedirect: true });
        return data;
    }

    static async withdrawApplication(id: number) {
        const { data } = await api.post(`applications/${id}/withdraw`, undefined, { skipNotFoundRedirect: true });
        return data;
    }

    static async withdrawAssignment(id: number, reason?: string): Promise<Withdrawal & { id: number }> {
        const { data } = await api.post(
            `assignments/${id}/withdraw`,
            { reason: reason || undefined },
            { skipNotFoundRedirect: true },
        );
        return data;
    }

    /** Justificatif (PDF, PNG ou JPEG, 2 Mo) d'un désistement tardif : envoi multipart. */
    static async uploadAttachment(withdrawalId: number, file: File): Promise<Withdrawal> {
        const form = new FormData();
        form.append("file", file);
        const { data } = await api.post(`withdrawals/${withdrawalId}/attachment`, form, { skipNotFoundRedirect: true });
        return data;
    }

    static async acceptOffer(id: number) {
        const { data } = await api.post(`waitlist-offers/${id}/accept`, undefined, { skipNotFoundRedirect: true });
        return data;
    }

    static async declineOffer(id: number) {
        const { data } = await api.post(`waitlist-offers/${id}/decline`, undefined, { skipNotFoundRedirect: true });
        return data;
    }

    // ------------------------- Équipe de l'association (lot 4b) -------------------------

    static async eventApplications(eventId: number): Promise<EventApplications> {
        const { data } = await api.get(`event/${eventId}/applications`, { skipNotFoundRedirect: true });
        return data;
    }

    static async eventWithdrawals(eventId: number): Promise<ManagedWithdrawal[]> {
        const { data } = await api.get(`event/${eventId}/withdrawals`, { skipNotFoundRedirect: true });
        return data;
    }

    static async decide(id: number, decision: "accept" | "deny", note?: string) {
        const { data } = await api.post(
            `applications/${id}/decision`,
            { decision, note: note || undefined },
            { skipNotFoundRedirect: true },
        );
        return data;
    }

    static async offerSeat(slotId: number, applicationId: number) {
        const { data } = await api.post(`task-slot/${slotId}/waitlist/offer`, { applicationId }, { skipNotFoundRedirect: true });
        return data;
    }

    static async cancelOffer(id: number) {
        const { data } = await api.post(`waitlist-offers/${id}/cancel`, undefined, { skipNotFoundRedirect: true });
        return data;
    }

    static async reviewWithdrawal(id: number, body: { justified: boolean; penaltyApplicable?: boolean; note?: string }) {
        const { data } = await api.post(`withdrawals/${id}/review`, body, { skipNotFoundRedirect: true });
        return data;
    }

    /** Justificatif privé : récupéré avec la session puis enregistré localement (jamais d'URL publique). */
    static async downloadAttachment(withdrawalId: number, fileName: string) {
        const { data } = await api.get<Blob>(`withdrawals/${withdrawalId}/attachment`, {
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
