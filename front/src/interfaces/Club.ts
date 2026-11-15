import type { Image } from "./Image";
import type { Address } from "./Address";

export interface Club {
    id: number;
    name: string;
    address: Address;
    user_id: number;
    description: string;
    domains: string[];
    is_public: boolean;
    medias: Image[];

}

/** Ligne de la liste d'administration (GET /club, réservé aux admins). */
export interface AdminClubSummary {
    id: number;
    name: string;
    is_public: boolean;
    created_at: string;
    address: { city: string; postal_code: string };
    user: { id: number; mail: string };
    _count: { event: number };
}
