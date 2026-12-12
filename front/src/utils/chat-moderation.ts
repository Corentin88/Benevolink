// Règles d'affichage de la modération et des signalements du chat (lots 7h-7i).
// Aucune règle de droits ici : le serveur reste l'autorité. Module sans import d'exécution
// (testé par `npm run test:unit`).
import type {
  AdminReport,
  AdminRouteReason,
  ChatReportReason,
  ChatReportStatus,
  ChatReportTargetType,
  ChatRole,
  ModerationKind,
} from "../interfaces/Chat";

export const REASON_MIN = 3;
export const REASON_MAX = 500;
export const NOTE_MAX = 1000;
export const DETAILS_MAX = 1000;

export const REPORT_REASON_LABELS: Record<ChatReportReason, string> = {
  harassment: "Harcèlement ou insultes",
  discrimination: "Discrimination",
  threat: "Menace ou violence",
  spam: "Spam ou publicité",
  personal_data: "Données personnelles",
  inappropriate: "Contenu inapproprié",
  abuse_of_power: "Abus de pouvoir",
  other: "Autre",
};

export const REPORT_REASONS = Object.keys(REPORT_REASON_LABELS) as ChatReportReason[];

export const reportReasonLabel = (reason: string): string =>
  REPORT_REASON_LABELS[reason as ChatReportReason] ?? reason;

export const MODERATION_KIND_LABELS: Record<ModerationKind, string> = {
  message_removed: "Message retiré",
  attachment_removed: "Fichier retiré",
  warning: "Avertissement",
  exclusion: "Exclusion de l'événement",
  message_restored: "Message rétabli",
  attachment_restored: "Fichier rétabli",
  exclusion_lifted: "Exclusion levée",
};

export const moderationKindLabel = (kind: string): string =>
  MODERATION_KIND_LABELS[kind as ModerationKind] ?? kind;

export type StatusTone = "warning" | "brand" | "neutral" | "danger";

/** Gravité d'une mesure : l'exclusion est la plus lourde, un rétablissement est positif. */
export const moderationKindTone = (kind: ModerationKind): StatusTone => {
  if (kind === "exclusion") return "danger";
  if (kind === "message_restored" || kind === "attachment_restored" || kind === "exclusion_lifted") return "brand";
  return "warning";
};

export const REPORT_STATUS_LABELS: Record<ChatReportStatus, string> = {
  open: "En cours d'examen",
  upheld: "Retenu",
  rejected: "Rejeté",
};

export const reportStatusTone = (status: ChatReportStatus): StatusTone =>
  status === "open" ? "warning" : status === "upheld" ? "brand" : "neutral";

export const REPORT_TARGET_LABELS: Record<ChatReportTargetType, string> = {
  message: "Message",
  attachment: "Fichier",
  announcement: "Annonce",
  behavior: "Comportement",
  moderation: "Décision de modération contestée",
};

export const ROUTE_REASON_LABELS: Record<AdminRouteReason, string> = {
  direct: "Transmis directement à l'administration",
  grave: "Motif grave",
  team_member: "Concerne un membre de l'équipe",
  contest: "Contestation d'une décision",
  team_escalated: "Transmis par l'équipe",
  unresolved: "Sans décision de l'équipe depuis 72 h",
};

export const AUTHOR_ROLE_LABELS: Record<ChatRole | "admin", string> = {
  principal: "l'organisateur principal",
  co_organizer: "un co-organisateur",
  manager: "l'équipe de l'association",
  volunteer: "un bénévole",
  admin: "l'administration",
};

export const authorRoleLabel = (role: ChatRole | "admin"): string => AUTHOR_ROLE_LABELS[role] ?? "la modération";

export const trimmedLength = (value: string): number => value.trim().length;

/** Motif de modération valide (3 à 500 caractères après suppression des espaces de bord). */
export const isValidReason = (value: string): boolean => {
  const n = trimmedLength(value);
  return n >= REASON_MIN && n <= REASON_MAX;
};

/** Note de décision visible du déclarant (3 à 1000 caractères). */
export const isValidNote = (value: string): boolean => {
  const n = trimmedLength(value);
  return n >= REASON_MIN && n <= NOTE_MAX;
};

/** Contestation : une décision sans accès au salon se signale avec `roomId: 0`. */
export const CONTEST_ROOM_ID = 0;

/**
 * Cases proposées dans le formulaire de décision d'administration : seulement celles que le
 * serveur autorise (`actions.x`), dans un ordre stable.
 */
export type AdminActionKey = "remove" | "restore" | "warn" | "liftExclusion" | "suspend";
export const ADMIN_ACTION_LABELS: Record<AdminActionKey, string> = {
  remove: "Retirer le contenu",
  restore: "Rétablir le contenu",
  warn: "Avertir la personne visée",
  liftExclusion: "Lever l'exclusion de l'événement",
  suspend: "Suspendre le compte",
};

export function availableAdminActions(actions: AdminReport["actions"] | null | undefined): AdminActionKey[] {
  if (!actions) return [];
  return (Object.keys(ADMIN_ACTION_LABELS) as AdminActionKey[]).filter((key) => actions[key] === true);
}

/** Les cases ne s'appliquent qu'à une décision « retenu » : rejeter n'envoie aucune mesure. */
export function decisionMeasures(
  decision: "upheld" | "rejected",
  chosen: Partial<Record<AdminActionKey, boolean>>,
  allowed: AdminActionKey[],
): Partial<Record<AdminActionKey, true>> {
  if (decision !== "upheld") return {};
  const out: Partial<Record<AdminActionKey, true>> = {};
  for (const key of allowed) if (chosen[key]) out[key] = true;
  return out;
}

/** Retirer et rétablir s'excluent : choisir l'un décoche l'autre. */
export function toggleMeasure(
  chosen: Partial<Record<AdminActionKey, boolean>>,
  key: AdminActionKey,
  value: boolean,
): Partial<Record<AdminActionKey, boolean>> {
  const next = { ...chosen, [key]: value };
  if (value && key === "remove") next.restore = false;
  if (value && key === "restore") next.remove = false;
  return next;
}

/** Suspension de compte : confirmation explicite obligatoire avant l'envoi. */
export const needsSuspendConfirmation = (measures: Partial<Record<AdminActionKey, boolean>>): boolean =>
  measures.suspend === true;

/** Décision contestable seulement si le serveur l'indique et qu'aucune contestation n'existe déjà. */
export const canContestDecision = (decision: { contestable: boolean; contestReportId: number | null }): boolean =>
  decision.contestable && decision.contestReportId === null;

export const exclusionStateLabel = (decision: { kind: ModerationKind; exclusionActive: boolean | null }): string | null => {
  if (decision.kind !== "exclusion") return null;
  if (decision.exclusionActive === null) return null;
  return decision.exclusionActive ? "Exclusion en vigueur" : "Exclusion levée";
};

/** Effets annoncés avant de confirmer une exclusion. */
export const EXCLUSION_EFFECTS: string[] = [
  "Ses affectations restantes à cet événement sont annulées et les places libérées.",
  "Ses présences déjà validées sont conservées.",
  "Son accès à la conversation de l'événement est retiré.",
  "Il ne pourra plus se porter candidat à cet événement.",
];

/** Message affiché quand une action est refusée faute de droit de modération sur la cible. */
export const MODERATION_ERROR_FALLBACKS: Record<string, string> = {
  MODERATION_HIERARCHY: "Vous ne pouvez pas modérer cette personne ou ce contenu.",
  EVENT_EXCLUDED: "Vous avez été exclu de cet événement.",
  REPORT_EXISTS: "Ce contenu a déjà été signalé et le signalement est en cours d'examen.",
  ACCOUNT_SUSPENDED: "Ce compte est suspendu.",
  REPORT_NOT_ESCALABLE: "Ce signalement ne peut pas être transmis à l'administration.",
};

/** Message d'une erreur : le message de l'API prime, sinon le repli du code, sinon `fallback`. */
export function moderationErrorText(code: string | undefined, apiMessage: string | undefined, fallback: string): string {
  if (apiMessage && apiMessage.trim()) return apiMessage;
  return (code && MODERATION_ERROR_FALLBACKS[code]) || fallback;
}

// ── Repli côté front des droits de modération (le serveur reste l'autorité : 403 MODERATION_HIERARCHY) ──

export const ROLE_RANK: Record<ChatRole, number> = { principal: 3, co_organizer: 2, manager: 3, volunteer: 1 };

/**
 * `moderatable` est absent des messages diffusés par socket (vue commune) : on le déduit.
 * Valeur du serveur si présente, sinon : équipe habilitée, message actif, pas le sien, rang strictement supérieur.
 */
export function isModeratable(
  item: { moderatable?: boolean; mine?: boolean; status?: string; authorRole?: ChatRole | null },
  myRole: ChatRole | null | undefined,
  canModerate: boolean,
): boolean {
  if (typeof item.moderatable === "boolean") return item.moderatable;
  if (!canModerate || !myRole || item.mine || item.status !== "active" || !item.authorRole) return false;
  return ROLE_RANK[myRole] > ROLE_RANK[item.authorRole];
}

/** Droits sur un participant : valeur du serveur, sinon rang strictement supérieur (jamais soi-même). */
export function participantModeration(
  participant: { userId: number; role: ChatRole; moderation?: { warn: boolean; exclude: boolean } },
  myRole: ChatRole | null | undefined,
  myUserId: number | null,
  canModerate: boolean,
  canExclude: boolean,
): { warn: boolean; exclude: boolean } {
  if (participant.moderation) return participant.moderation;
  if (!canModerate || !myRole || participant.userId === myUserId) return { warn: false, exclude: false };
  const higher = ROLE_RANK[myRole] > ROLE_RANK[participant.role];
  return { warn: higher, exclude: higher && canExclude };
}
