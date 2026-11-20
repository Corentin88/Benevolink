import type {
  chat_report_reason,
  chat_report_target,
  chat_role,
} from 'prisma/generated/prisma/enums';

/**
 * Règles pures de la modération du chat (lots 7h-7i, CDC §7.11-7.14).
 * Hiérarchie : principal et gestionnaires de l'association (rang égal, aucune modération
 * croisée) > co-organisateurs > bénévoles (CDC §7.18, validé). Un modérateur n'agit
 * que sur un rang STRICTEMENT inférieur au sien et jamais sur lui-même : aucun co-organisateur
 * contre le principal ou un autre co-organisateur. Exclusion : principal seul, bénévoles seuls.
 */

export const RANK: Record<chat_role, number> = {
  principal: 3,
  co_organizer: 2,
  manager: 3,
  volunteer: 1,
};

export const TEAM: readonly chat_role[] = [
  'principal',
  'co_organizer',
  'manager',
];

/** Rang protégé d'une cible : le plus élevé entre son rôle courant et le rôle figé du contenu. */
export function targetRank(
  current: chat_role | null | undefined,
  frozen?: chat_role | null,
): number {
  return Math.max(current ? RANK[current] : 0, frozen ? RANK[frozen] : 0, 1);
}

export function outranks(
  actor: chat_role | null | undefined,
  actorId: number,
  targetId: number | null,
  current: chat_role | null | undefined,
  frozen?: chat_role | null,
): boolean {
  if (!actor || !TEAM.includes(actor)) return false;
  if (targetId !== null && targetId === actorId) return false;
  return RANK[actor] > targetRank(current, frozen);
}

/** Exclusion : principal seul, contre un participant qui n'appartient pas à l'équipe. */
export function canExclude(
  actor: chat_role | null | undefined,
  actorId: number,
  targetId: number,
  targetIsTeam: boolean,
): boolean {
  return actor === 'principal' && actorId !== targetId && !targetIsTeam;
}

export const GRAVE_REASONS: readonly chat_report_reason[] = [
  'threat',
  'discrimination',
];

export type RouteReason =
  | 'direct'
  | 'grave'
  | 'team_member'
  | 'contest'
  | 'team_escalated'
  | 'unresolved';

/**
 * Circuit d'un signalement (règle 12) : administration pour une demande directe, une
 * contestation de décision, un incident grave ou un incident visant l'équipe ; sinon équipe.
 */
export function reportRoute(input: {
  toAdmin: boolean;
  targetType: chat_report_target;
  reason: chat_report_reason;
  targetRole: chat_role | null;
}): { route: 'team' | 'admin'; routeReason: RouteReason | null } {
  if (input.targetType === 'moderation')
    return { route: 'admin', routeReason: 'contest' };
  if (input.toAdmin) return { route: 'admin', routeReason: 'direct' };
  if (input.targetRole && TEAM.includes(input.targetRole))
    return { route: 'admin', routeReason: 'team_member' };
  if (GRAVE_REASONS.includes(input.reason))
    return { route: 'admin', routeReason: 'grave' };
  return { route: 'team', routeReason: null };
}

/** Délai après lequel le déclarant peut transmettre à l'administration un dossier non traité. */
export const ESCALATION_DELAY_MS = 72 * 3600_000;

export function canReporterEscalate(
  r: { route: 'team' | 'admin'; status: string; created_at: Date },
  now: Date,
) {
  return (
    r.route === 'team' &&
    r.status === 'open' &&
    now.getTime() - r.created_at.getTime() >= ESCALATION_DELAY_MS
  );
}

/** Conservation des preuves et décisions : trois mois après la résolution (règle 14). */
export const RETENTION_MONTHS = Number(
  process.env.CHAT_REPORT_RETENTION_MONTHS ?? 3,
);

export function retentionEnd(
  resolvedAt: Date,
  months = RETENTION_MONTHS,
): Date {
  const d = new Date(resolvedAt.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** Clé d'unicité d'un dossier ouvert : un déclarant, une cible. */
export function openKey(
  reporterId: number,
  t: {
    targetType: chat_report_target;
    messageId?: number | null;
    attachmentId?: number | null;
    userId?: number | null;
    moderationId?: number | null;
    eventId: number;
  },
): string {
  const ref =
    t.targetType === 'attachment'
      ? `a${t.attachmentId}`
      : t.targetType === 'moderation'
        ? `d${t.moderationId}`
        : t.targetType === 'behavior'
          ? `u${t.userId}:e${t.eventId}`
          : `m${t.messageId}`;
  return `${reporterId}:${ref}`;
}

export class ModerationRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Motif ou note obligatoire, borné, sans caractères de contrôle. */
export function cleanText(
  raw: unknown,
  min: number,
  max: number,
  field = 'Motif',
) {
  const text =
    typeof raw === 'string'
      ? raw
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
          .trim()
      : '';
  if (text.length < min)
    throw new ModerationRuleError(
      'REASON_REQUIRED',
      `${field} obligatoire (${min} caractères au moins).`,
    );
  if (text.length > max)
    throw new ModerationRuleError(
      'REASON_TOO_LONG',
      `${field} trop long (${max} caractères au plus).`,
    );
  return text;
}

export const REASON_LABELS: Record<chat_report_reason, string> = {
  harassment: 'Harcèlement ou insultes',
  discrimination: 'Discrimination',
  threat: 'Menace ou violence',
  spam: 'Spam ou publicité',
  personal_data: 'Données personnelles',
  inappropriate: 'Contenu inapproprié',
  abuse_of_power: 'Abus de pouvoir',
  other: 'Autre',
};
