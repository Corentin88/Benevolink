import type { PracticalInfo } from "./Discovery";

/** Adresse spécifique d'une mission (null : adresse de l'événement) */
export interface TaskAddress {
    num?: string;
    street?: string;
    city: string;
    postal_code: string;
    country: string;
}

export type TaskPhase = "before" | "during" | "after";
export type SlotStatus = "open" | "closed" | "cancelled";
/** Disponibilité calculée par l'API depuis les affectations réelles */
export type SlotAvailability = "open" | "full" | "closed" | "cancelled" | "past";

export interface TaskSlot {
    id: number;
    start: string;
    end: string;
    capacity: number;
    status: SlotStatus;
    /** Verrou optimiste (à renvoyer à chaque modification) */
    version: number;
    assigned: number;
    /** Places réservées par une proposition à la liste d'attente */
    offered: number;
    /** Bénévoles en liste d'attente */
    waitlist: number;
    remaining: number;
    availability: SlotAvailability;
}

export interface Task {
    id: number;
    name: string;
    description: string;
    status: "in_progress" | "done" | "canceled";
    type: TaskPhase;
    /** Somme des capacités des créneaux non annulés */
    number_of_volunteer: number;
    /** Période couverte par les créneaux */
    start: string;
    end: string;
    version: number;
    _count: { task_assign: number };
    /** Compétences recherchées : compétences publiées du catalogue (indicatives) */
    skills: string[];
    /** Catégorie de mission (lot 6b) ; nulle si non classée ou ancienne tâche multi-catégories */
    category: string | null;
    /** Toutes les catégories de la mission (historique : parfois plusieurs) */
    categories: string[];
    slots: TaskSlot[];
    practicalInfo?: PracticalInfo;
    address?: TaskAddress | null;
}

/** Affectation du bénévole connecté (GET /Task/Event/:id/user/) */
export interface MyAssignment {
    id: number;
    status: "active" | "change_pending" | "cancellation_requested" | "completed" | "no_show";
    slot: { id: number; start: string; end: string; status: SlotStatus } | null;
}

export interface MyTask extends Task {
    myAssignments: MyAssignment[];
}

export interface SlotInput {
    start: string;
    end: string;
    capacity: number;
}

export interface TaskInput {
    name: string;
    description: string;
    type: TaskPhase;
    skills: string[];
    /** Catégorie de mission ; omise : inchangée */
    category?: string;
    practicalInfo?: PracticalInfo;
    /** null : adresse de l'événement */
    address?: TaskAddress | null;
}
