import { useOutletContext } from "react-router";
import type { Club } from "../../interfaces/Club";

export interface ClubReputationContext {
  club: Club;
}

/** Association de la route, transmise aux onglets (une seule source : l'identifiant d'URL). */
export const useReputationClub = () => useOutletContext<ClubReputationContext>().club;
