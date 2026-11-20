/** Jalon 2c — compte unique multi-activités (contrat de GET /account et routes /profil/me/*). */
export interface AccountOverview {
  id: number;
  mail: string;
  role: "volunteer" | "admin";
  emailVerified: boolean;
  /** Propriétaire ou gestionnaire d'au moins une association : espace organisateur affiché. */
  isOrganizer: boolean;
  /** Co-organisateur ou principal délégué d'au moins un événement (aucun droit global). */
  hasEventDelegation?: boolean;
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

/** Compétence du profil : niveau déclaratif facultatif de 1 (débutant) à 3 (confirmé), `null` = non précisé. */
export interface SkillLevel {
  skill_name: string;
  /** Anciens profils : 4 et 5 existent encore, affichés « Confirmé » */
  level: number | null;
  /** pending : proposée, en attente de validation (visible sur le profil, jamais suggérée) */
  status: SkillStatus;
}

export type SkillStatus = "pending" | "approved" | "rejected";

/** Catalogue côté administration (GET /admin/skills). */
export interface AdminSkill {
  name: string;
  status: SkillStatus;
  created_at: string;
  /** Nombre de profils qui l'utilisent */
  usage: number;
}

// ── Suppression du compte (BL-IDENT-04) ──
export interface OwnedOrganizationState {
  id: number;
  name: string;
  status: "active" | "archived" | "suspended";
  pendingTransfer: boolean;
  upcomingPublishedEvents: number;
  /** Association active : transfert ou archivage exigé avant la suppression */
  requiresResolution: boolean;
}

export interface DeletionPreview {
  isAdmin: boolean;
  ownedOrganizations: OwnedOrganizationState[];
  managedOrganizations: { id: number; name: string }[];
  upcomingAssignments: number;
  pendingApplications: number;
  pastMissions: number;
}

export interface DeleteAccountPayload {
  currentPassword: string;
  confirmation: string;
  archiveOwnedOrganizations?: boolean;
}

/** Mot à saisir pour confirmer la suppression (contrôlé aussi par l'API). */
export const DELETE_CONFIRMATION_WORD = "SUPPRIMER";

export interface SkillLevelInput {
  name: string;
  /** Facultatif : 1 à 3, `null` = non précisé */
  level: number | null;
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
  2: "Intermédiaire",
  3: "Confirmé",
};

/** Libellé d'un niveau déclaratif ; les anciennes valeurs 4 et 5 sont affichées « Confirmé ». */
export function skillLevelLabel(level: number | null | undefined): string {
  if (level === null || level === undefined) return "Non précisé";
  return SKILL_LEVEL_LABELS[Math.min(3, Math.max(1, level))] ?? "Non précisé";
}

/** Valeur enregistrable : 1 à 3 ou `null` (4 et 5 anciens ramenés à 3). */
export function normalizeSkillLevel(level: number | null | undefined): number | null {
  if (level === null || level === undefined || !Number.isFinite(level) || level < 1) return null;
  return Math.min(3, Math.round(level));
}
export const MAX_SKILLS = 30;
export const MAX_DOMAINS = 20;