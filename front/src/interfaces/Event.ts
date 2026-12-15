import type { Address } from "./Address";
import type { Image } from "./Image";
import type { Task } from "./Task";
import type { EventCapability } from "./Chat";
import type { EventMedia, PracticalInfo } from "./Discovery";

/** Cycle de vie d'un événement (BL-EVT-06) */
export type EventStatus = "draft" | "published" | "in_progress" | "end" | "cancelled";

export interface EventStatusHistoryEntry {
    from_status: EventStatus | null;
    to_status: EventStatus;
    reason: string | null;
    created_at: string;
    /** null : transition automatique (début / fin de l'événement) */
    user_id: number | null;
}

export interface IEvent{
    id : number;
    media_association: Image[];
    name : string;
    demo?: boolean;
    demoApplications?: number;
    description : string;
    start : Date;
    end : Date;
    address : Address;
    status : EventStatus;
    /** Fuseau IANA de l'événement (affichage des horaires) */
    timezone : string;
    published_at ?: string | null;
    cancelled_at ?: string | null;
    cancellation_reason ?: string | null;
    closed_at ?: string | null;
    organization_id : number;
    organization_name : string;
    tasks : Task[];
    numberOfVolunteer : number;
    maxVolunteer : number;
    event_domain : string[];
    task ?: Task[]
    /** Détail : le compte courant gère l'association de l'événement (ou est admin) */
    canManage ?: boolean;
    /** Détail : capacités du compte sur cet événement (membre, co-organisateur, principal délégué) */
    capabilities ?: EventCapability[];
    /** Détail, équipe uniquement : manques empêchant la publication d'un brouillon */
    publishIssues ?: string[];
    /** Détail, équipe uniquement : inscrits et candidatures actives */
    activeParticipants ?: number;
    /** Reconfirmations en attente de réponse (équipe de l'association) */
    pendingReconfirmations ?: number;
    status_history ?: EventStatusHistoryEntry[];
    /** Lot 8 : informations pratiques et galerie (couverture = premier média) */
    practicalInfo ?: PracticalInfo;
    media ?: EventMedia[];
}

/** Compteurs « à traiter » d'un événement géré (créneaux encore éligibles) — lot 4e */
export interface ApplicationCounts {
    /** Candidatures en attente de décision */
    toDecide: number;
    /** Liste d'attente sans proposition en cours */
    waitlisted: number;
    /** Propositions de place envoyées, sans réponse */
    offered: number;
    /** Désistements tardifs à examiner */
    withdrawalsToReview: number;
}

export type ManagedEvent = IEvent & {
    /** member : membre de l'association ; delegate : co-organisateur ou principal délégué */
    access?: "member" | "delegate";
    organization: { id: number; name: string; status: string } | null;
    applicationCounts: ApplicationCounts;
};

export interface ManagedEventsResponse {
    events: ManagedEvent[];
    counts: Record<EventStatus, number>;
    organizations: { id: number; name: string; status: string }[];
}
