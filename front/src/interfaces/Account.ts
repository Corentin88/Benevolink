/** Jalon 2c — compte unique multi-activités (contrat de GET /account et routes /profil/me/*). */
export interface AccountOverview {
  id: number;
  mail: string;
  role: "volunteer" | "admin";
  emailVerified: boolean;
  /** Propriétaire ou gestionnaire d'au moins une association : espace organisateur affiché. */
  isOrganizer: boolean;
  /** Nouvelle adresse en attente de confirmation (null sinon). */
  pendingMail: string | null;
  createdAt: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface RequestEmailChangePayload {
  mail: string;
  currentPassword: string;
}

/** Compétence du profil : niveau de 1 (débutant) à 5 (expert). */
export interface SkillLevel {
  skill_name: string;
  level: number;
}

export interface SkillLevelInput {
  name: string;
  level: number;
}

/** Mission réellement affectée (GET /profil/me/missions), la plus récente d'abord. */
export interface Mission {
  taskId: number;
  taskName: string;
  taskStatus: "in_progress" | "done" | "canceled";
  start: string;
  end: string;
  assignedAt: string;
  /** Fin de la mission non encore passée */
  upcoming: boolean;
  event: { id: number; name: string; status: string };
  organization: { id: number; name: string } | null;
}

export const SKILL_LEVEL_LABELS: Record<number, string> = {
  1: "Débutant",
  2: "Notions",
  3: "Intermédiaire",
  4: "Confirmé",
  5: "Expert",
};
export const MAX_SKILLS = 30;
export const MAX_DOMAINS = 20;