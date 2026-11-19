import type { FileFormat } from 'src/antivirus/file-inspection';

/**
 * Pièces jointes du chat (lot 7g) : quotas et formats validés, configurables côté serveur
 * (variables `CHAT_QUOTA_*`, en octets / nombre). Règles pures.
 */

const MB = 1024 * 1024;
const env = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

export interface RoleQuota {
  fileMax: number;
  filesPerMessage: number;
  perDay: number;
  perEvent: number;
}

export interface ChatQuotas {
  team: RoleQuota;
  volunteer: RoleQuota;
  /** Volume total de l'événement */
  eventTotal: number;
  /** Part réservée à l'équipe dans le volume total */
  teamReserved: number;
}

export function chatQuotas(): ChatQuotas {
  return {
    team: {
      fileMax: env('CHAT_QUOTA_TEAM_FILE', 10 * MB),
      filesPerMessage: env('CHAT_QUOTA_TEAM_FILES_PER_MESSAGE', 5),
      perDay: env('CHAT_QUOTA_TEAM_DAY', 50 * MB),
      perEvent: env('CHAT_QUOTA_TEAM_EVENT', 100 * MB),
    },
    volunteer: {
      fileMax: env('CHAT_QUOTA_VOLUNTEER_FILE', 2 * MB),
      filesPerMessage: env('CHAT_QUOTA_VOLUNTEER_FILES_PER_MESSAGE', 2),
      perDay: env('CHAT_QUOTA_VOLUNTEER_DAY', 5 * MB),
      perEvent: env('CHAT_QUOTA_VOLUNTEER_EVENT', 10 * MB),
    },
    eventTotal: env('CHAT_QUOTA_EVENT_TOTAL', 250 * MB),
    teamReserved: env('CHAT_QUOTA_EVENT_TEAM_RESERVED', 100 * MB),
  };
}

export const VOLUNTEER_FORMATS: readonly FileFormat[] = [
  'jpeg',
  'png',
  'webp',
  'pdf',
];
export const TEAM_FORMATS: readonly FileFormat[] = [
  ...VOLUNTEER_FORMATS,
  'docx',
  'odt',
  'txt',
  'xlsx',
  'ods',
  'csv',
  'pptx',
  'odp',
];

/** Volumes déjà engagés (fichiers en réservation, en quarantaine et disponibles). */
export interface QuotaUsage {
  /** Compte, 24 dernières heures (tous salons ; suppression comprise : pas de contournement) */
  userDay: number;
  /** Compte, cet événement */
  userEvent: number;
  /** Événement, toutes personnes */
  eventTotal: number;
  /** Événement, bénévoles seulement */
  eventVolunteers: number;
}

export type QuotaRefusal =
  | 'FILE_TOO_LARGE'
  | 'QUOTA_DAY'
  | 'QUOTA_USER_EVENT'
  | 'QUOTA_EVENT';

export const QUOTA_MESSAGES: Record<QuotaRefusal, string> = {
  FILE_TOO_LARGE: 'Fichier trop volumineux pour votre rôle.',
  QUOTA_DAY: 'Quota quotidien de fichiers atteint (24 heures glissantes).',
  QUOTA_USER_EVENT: 'Votre quota de fichiers pour cet événement est atteint.',
  QUOTA_EVENT: 'L’espace de fichiers de cet événement est plein.',
};

/**
 * Décision de quota pour un nouveau fichier. Bénévoles : volume total de l'événement moins la
 * part réservée à l'équipe ; équipe : volume total.
 */
export function quotaRefusal(
  q: ChatQuotas,
  team: boolean,
  size: number,
  usage: QuotaUsage,
): QuotaRefusal | null {
  const role = team ? q.team : q.volunteer;
  if (size > role.fileMax) return 'FILE_TOO_LARGE';
  if (usage.userDay + size > role.perDay) return 'QUOTA_DAY';
  if (usage.userEvent + size > role.perEvent) return 'QUOTA_USER_EVENT';
  if (usage.eventTotal + size > q.eventTotal) return 'QUOTA_EVENT';
  if (!team && usage.eventVolunteers + size > q.eventTotal - q.teamReserved)
    return 'QUOTA_EVENT';
  return null;
}

/** Statuts qui occupent le quota d'événement (le quota quotidien compte aussi les supprimés). */
export const OCCUPYING = ['reserved', 'quarantined', 'available'] as const;
/** Statuts exclus du quota quotidien (refusés par l'analyse, jamais déposés) */
export const DAY_EXCLUDED = ['rejected', 'infected', 'expired'] as const;

/** Délais de conservation */
export const RESERVATION_TIMEOUT_MS = 60 * 60_000;
export const ABANDON_AFTER_MS = 24 * 3_600_000;
