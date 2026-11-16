import type { BadgeTone } from "../components/ui/Badge";
import type { User } from "../interfaces/User";

/** Rôles globaux. « Organisateur » n'est plus un rôle : c'est une activité liée aux associations. */
export type UserRole = User["role"];

export const ROLES: UserRole[] = ["volunteer", "admin"];

export const ROLE_LABELS: Record<UserRole, string> = {
  volunteer: "Utilisateur",
  admin: "Administrateur",
};

export const ROLE_TONES: Record<UserRole, BadgeTone> = {
  volunteer: "brand",
  admin: "violet",
};