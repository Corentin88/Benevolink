/** Libellés et tons des statuts et rôles d'association (jalon 2a). */
import type { BadgeTone } from "../components/ui/Badge";
import type { ClubRole, ClubStatus } from "../interfaces/Club";

export const CLUB_STATUS_LABELS: Record<ClubStatus, string> = {
  active: "Active",
  archived: "Archivée",
  suspended: "Suspendue",
};

export const CLUB_STATUS_TONES: Record<ClubStatus, BadgeTone> = {
  active: "brand",
  archived: "neutral",
  suspended: "danger",
};

export const CLUB_ROLE_LABELS: Record<ClubRole, string> = {
  owner: "Propriétaire",
  manager: "Gestionnaire",
};
