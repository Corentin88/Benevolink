import { api } from "../utils/axios-client";
import type { EventStatus, IEvent, ManagedEventsResponse } from "../../interfaces/Event";
import type { Image } from "../../interfaces/Image";
import type { Task } from "../../interfaces/Task";

export interface HomePageResponse {
    Event: IEvent[]
    EventUpcoming: IEvent[]
    EventNeed: IEvent[]
    /** Missions à venir du compte connecté */
    YourEvent: IEvent[]
    /** Événements à venir des associations possédées ou gérées */
    YourOrganizedEvent: IEvent[]
    page: number
}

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
    Images?: Pick<Image, "title" | "url">[];
    Tasks?: (Omit<Task, "_count"> & { _count?: Task["_count"] })[];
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

    static async EventHomePage(): Promise<HomePageResponse> {
        const { data } = await api.get("Event/homePage")
        return {
            ...data,
            Event: mapDomains(data.Event),
            EventUpcoming: mapDomains(data.EventUpcoming),
            EventNeed: mapDomains(data.EventNeed),
            YourEvent: mapDomains(data.YourEvent ?? []),
            YourOrganizedEvent: mapDomains(data.YourOrganizedEvent ?? []),
        }
    }

    static async EventPage(page: number): Promise<{ Event: IEvent[], totalPages: number }> {
        const { data } = await api.get(`Event?page=${page}`)
        return {
            ...data,
            Event: mapDomains(data.Event),
        }
    }
// Tous les events en cours/à venir sans pagination — pour la carte
    static async EventMap(): Promise<IEvent[]> {
        const { data } = await api.get("event/map")
        return mapDomains(data)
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

    static async cancelEvent(id: number, reason: string): Promise<IEvent & { cancelledApplications: number; assignedVolunteers: number }> {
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
