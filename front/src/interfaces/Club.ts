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
