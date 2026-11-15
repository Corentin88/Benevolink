import type { BadgeTone } from "../components/ui/Badge";
import type { User } from "../interfaces/User";

export type UserRole = User["role"];

export const ROLES: UserRole[] = ["volunteer", "organisator", "admin"];

export const ROLE_LABELS: Record<UserRole, string> = {
  volunteer: "Bénévole",
  organisator: "Organisateur",
  admin: "Administrateur",
};

export const ROLE_TONES: Record<UserRole, BadgeTone> = {
  volunteer: "brand",
  organisator: "info",
  admin: "violet",
};
