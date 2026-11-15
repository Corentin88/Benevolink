import { user_role } from "prisma/generated/prisma/enums";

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
  domains:string[];
  medias:{
    id: number;
    title: string;
    url: string;
  }[];

}