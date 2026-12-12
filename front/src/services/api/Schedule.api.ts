import type {
    EventHistory,
    EventReconfirmations,
    MyReconfirmation,
    ScheduleImpact,
} from "../../interfaces/Schedule";
import { api } from "../utils/axios-client";

/** Reports, annulations de créneaux et reconfirmations (jalon 3c). `dryRun` : aperçu sans écriture. */
export class ScheduleApi {
    static async rescheduleEvent(
        eventId: number,
        body: { start: string; end: string; reason: string; dryRun?: boolean },
    ): Promise<ScheduleImpact> {
        const { data } = await api.post(`event/${eventId}/reschedule`, body);
        return data;
    }

    static async rescheduleSlot(
        slotId: number,
        body: { start: string; end: string; reason: string; version: number; dryRun?: boolean },
    ): Promise<ScheduleImpact> {
        const { data } = await api.post(`task-slot/${slotId}/reschedule`, body);
        return data;
    }

    static async cancelSlot(
        slotId: number,
        body: { reason: string; version: number; dryRun?: boolean },
    ): Promise<ScheduleImpact> {
        const { data } = await api.post(`task-slot/${slotId}/cancel`, body);
        return data;
    }

    static async eventReconfirmations(eventId: number): Promise<EventReconfirmations> {
        const { data } = await api.get(`event/${eventId}/reconfirmations`);
        return data;
    }

    static async eventHistory(eventId: number): Promise<EventHistory> {
        const { data } = await api.get(`event/${eventId}/history`);
        return data;
    }

    static async mine(): Promise<MyReconfirmation[]> {
        const { data } = await api.get("reconfirmations/mine");
        return data;
    }

    static async accept(id: number): Promise<MyReconfirmation> {
        const { data } = await api.post(`reconfirmations/${id}/accept`);
        return data;
    }

    static async refuse(id: number, note?: string): Promise<MyReconfirmation> {
        const { data } = await api.post(`reconfirmations/${id}/refuse`, { note: note || undefined });
        return data;
    }
}
