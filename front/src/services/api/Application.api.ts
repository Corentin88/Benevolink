import type { MyApplications, Withdrawal } from "../../interfaces/Application";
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
}
