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
    skill_category: string[];
    slots: TaskSlot[];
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
    skill_category: string[];
}
