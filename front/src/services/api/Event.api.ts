import type { CreateEventData } from "../../pages/CreateEvenement";
import { api } from "../utils/axios-client";
import type { IEvent } from "../../interfaces/Event";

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

// L'API renvoie les domaines sous forme de chaînes ou d'objets event_domain selon la route
type RawEvent = Omit<IEvent, "event_domain"> & {
    event_domain: (string | { domain_name: string })[]
}

function mapDomains(events: RawEvent[]): IEvent[] {
    return events.map(event => ({
        ...event,
        event_domain: event.event_domain
            .map((domain) => typeof domain === "string" ? domain : domain.domain_name)

    }))
}

export class EventApi {
    static async createEvent(body: CreateEventData) {
        const { data } = await api.post("event", body)
        return data;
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
    static async OneEvent(id: number) {
        const { data } = await api.get(`Event/${id}`, {
            headers: {
                "Cache-Control": "no-cache"
            }
        })
        const [Event] = mapDomains([data])

        return Event
    }

    static async patchEvent(body: unknown, id:number){
        const {data} = await api.patch(`event/${id}`, body)
        return data
    }
}
