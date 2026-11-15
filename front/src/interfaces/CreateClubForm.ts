import type { Address } from "./Address";

export type CreateClubForm = {
  name: string;
  description: string;
  address: Omit<Address, 'id'>;
  domains: string[];
  mediaUrl?: string;
  is_public: boolean;
  media?: string[];
};
