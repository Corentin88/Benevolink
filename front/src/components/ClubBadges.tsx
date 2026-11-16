import { BadgeCheck } from "lucide-react";
import Badge from "./ui/Badge";
import type { ClubRole, ClubStatus } from "../interfaces/Club";
import { CLUB_ROLE_LABELS, CLUB_STATUS_LABELS, CLUB_STATUS_TONES } from "../config/clubLabels";

/** Statut du cycle de vie d'une association (Active / Archivée / Suspendue). */
export const ClubStatusBadge = ({ status }: { status: ClubStatus }) => (
  <Badge tone={CLUB_STATUS_TONES[status]} dot>
    {CLUB_STATUS_LABELS[status]}
  </Badge>
);

/** Rôle de l'utilisateur courant dans l'association (valeur `myRole` de l'API). */
export const ClubRoleBadge = ({ role }: { role: ClubRole }) => (
  <Badge tone={role === "owner" ? "violet" : "info"}>{CLUB_ROLE_LABELS[role]}</Badge>
);

/**
 * Vérification interne Bénévolink (pas une certification officielle :
 * la fiche publique affiche cette mention à côté du badge).
 */
export const ClubVerifiedBadge = () => (
  <Badge tone="brand" className="gap-1">
    <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" />
    Vérifiée par Bénévolink
  </Badge>
);
