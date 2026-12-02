import { api } from "../utils/axios-client";
import type { PracticalInfo } from "../../interfaces/Discovery";
import type { EventStatus, IEvent, ManagedEventsResponse } from "../../interfaces/Event";

/** Corps de POST /event et PATCH /event/:id (le statut n'en fait jamais partie). */
export interface EventPayload {
    name?: string;
    description?: string;
    organization_id?: number;
    StartDate?: string;
    EndDate?: string;
    timezone?: string;
    address?: { num?: string; street?: string; city: string; postal_code: string; country: string };
    Domain?: string[];
    practicalInfo?: PracticalInfo;
}

// L'API renvoie les domaines sous forme de chaînes ou d'objets event_domain selon la route
type WithRawDomains<T> = Omit<T, "event_domain"> & {
    event_domain: (string | { domain_name: string })[]
}

function mapDomains<T extends IEvent>(events: WithRawDomains<T>[]): T[] {
    return events.map(event => ({
        ...event,
        event_domain: event.event_domain
            .map((domain) => typeof domain === "string" ? domain : domain.domain_name)
    }) as T)
}

export class EventApi {
    static async createEvent(body: EventPayload): Promise<IEvent> {
        const { data } = await api.post("event", body)
        return mapDomains<IEvent>([data])[0];
    }

    static async OneEvent(id: number): Promise<IEvent> {
        const { data } = await api.get(`Event/${id}`, {
            headers: {
                "Cache-Control": "no-cache"
            }
        })
        return mapDomains<IEvent>([data])[0]
    }

    static async patchEvent(body: EventPayload, id: number): Promise<IEvent> {
        const { data } = await api.patch(`event/${id}`, body)
        return mapDomains<IEvent>([data])[0]
    }

    /** Événements des associations gérées, tous statuts */
    static async managedEvents(filters: { status?: EventStatus; organizationId?: number }): Promise<ManagedEventsResponse> {
        const { data } = await api.get("event/managed", { params: filters })
        return { ...data, events: mapDomains(data.events) }
    }

    static async publishEvent(id: number): Promise<IEvent> {
        const { data } = await api.post(`event/${id}/publish`)
        return data
    }

    static async cancelEvent(id: number, reason: string): Promise<IEvent & { cancelledApplications: number; cancelledAssignments: number; cancelledReconfirmations: number }> {
        const { data } = await api.post(`event/${id}/cancel`, { reason })
        return data
    }

    static async closeEvent(id: number): Promise<IEvent> {
        const { data } = await api.post(`event/${id}/close`)
        return data
    }

    static async deleteEvent(id: number): Promise<void> {
        await api.delete(`event/${id}`)
    }
}
