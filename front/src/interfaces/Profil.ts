import type { Address } from "./Address";

export interface Profil{
    first_name: string;
    last_name: string;
    phone_number?: string;
    address?: Address;
    description?: string;
    profil_picture?: string | null;
}
