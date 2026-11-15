export interface ClubResponse {
  id: number;
  name: string;
  description: string | null;
  is_public: boolean;
  user_id: number;

  address: {
    id: number;
    num: string | null;
    street: string | null;
    city: string;
    postal_code: string;
    country: string;
  };
  domains: string[];
  medias: {
    id: number;
    title: string;
    url: string;
  }[];
}

/** Ligne de la liste d'administration des associations (GET /club, admin). */
export interface AdminClubSummary {
  id: number;
  name: string;
  is_public: boolean;
  created_at: Date;
  address: { city: string; postal_code: string };
  user: { id: number; mail: string };
  _count: { event: number };
}
