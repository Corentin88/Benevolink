import { assignment_status, event_status } from 'prisma/generated/prisma/enums';
import { effectiveEventEnd } from 'src/event/effective-end';

/**
 * Règles du salon de discussion d'un événement (lot 7a, règles 1, 2, 13 et 14 du §7).
 * Fonctions pures : état, échéances et permissions calculés à chaque requête à partir de
 * l'événement, de ses créneaux et des droits réels du compte (aucune date stockée).
 */

const H = 3_600_000;
/** Fin effective → lecture seule (règle 13). Configuré serveur. */
export const CHAT_OPEN_AFTER_END_MS = 24 * H;
/** Fin effective ou annulation → accès expiré, purge au 7i (règle 14). Configuré serveur. */
export const CHAT_EXPIRY_MS = 7 * 24 * H;

/**
 * team_only : brouillon, équipe organisatrice seule ; open : participants autorisés ;
 * read_only : consultation et signalement seulement ; expired : plus aucun accès au contenu.
 */
export type ChatRoomState = 'team_only' | 'open' | 'read_only' | 'expired';

/** Rôle événementiel effectif, du plus fort au plus faible. */
export type ChatRole = 'principal' | 'co_organizer' | 'manager' | 'volunteer';

export interface ChatTimelineInput {
  status: event_status;
  end: Date | null;
  closedAt: Date | null;
  cancelledAt: Date | null;
  /** Fin du dernier créneau non annulé (missions before/during/after comprises) */
  lastSlotEnd: Date | null;
}

export interface ChatTimeline {
  state: ChatRoomState;
  /** Fin effective (prévue tant que l'événement n'est pas terminé) ; annulation : date d'annulation */
  effectiveEndAt: Date | null;
  readOnlyAt: Date | null;
  expiresAt: Date | null;
}

/**
 * Fin effective = définition commune du cycle de vie (`effectiveEventEnd` : fin publique ou
 * dernière mission non annulée, after comprises), ou la clôture si elle est postérieure
 * (clôture manuelle tardive, événements clôturés avant le lot 7a à leur heure de fin).
 */
export function chatTimeline(
  input: ChatTimelineInput,
  now: Date,
): ChatTimeline {
  if (input.status === event_status.draft)
    return {
      state: 'team_only',
      effectiveEndAt: null,
      readOnlyAt: null,
      expiresAt: null,
    };

  let effectiveEndAt: Date | null;
  let readOnlyAt: Date | null;
  if (input.status === event_status.cancelled) {
    // Annulation : lecture seule immédiate (une date manquante = maintenant, jamais ouvert)
    effectiveEndAt = input.cancelledAt ?? now;
    readOnlyAt = effectiveEndAt;
  } else {
    effectiveEndAt = effectiveEventEnd(
      effectiveEventEnd(input.end, input.lastSlotEnd),
      input.status === event_status.end ? input.closedAt : null,
    );
    readOnlyAt = effectiveEndAt
      ? new Date(effectiveEndAt.getTime() + CHAT_OPEN_AFTER_END_MS)
      : null;
  }
  const expiresAt = effectiveEndAt
    ? new Date(effectiveEndAt.getTime() + CHAT_EXPIRY_MS)
    : null;

  const t = now.getTime();
  const state: ChatRoomState =
    expiresAt && t >= expiresAt.getTime()
      ? 'expired'
      : readOnlyAt && t >= readOnlyAt.getTime()
        ? 'read_only'
        : 'open';
  return { state, effectiveEndAt, readOnlyAt, expiresAt };
}

/**
 * Affectation donnant accès au salon : toute affectation non annulée (active, à reconfirmer,
 * désistement en examen, réalisée, absence), ou annulée PAR l'annulation de l'événement
 * (lecture conservée, règle 2). Une affectation annulée avant (désistement, créneau annulé,
 * reconfirmation refusée ou expirée) ne donne plus rien.
 */
export function assignmentGrantsAccess(
  assignment: { status: assignment_status; cancelled_at: Date | null },
  eventCancelledAt: Date | null,
): boolean {
  if (assignment.status !== assignment_status.cancelled) return true;
  return (
    eventCancelledAt !== null &&
    assignment.cancelled_at !== null &&
    assignment.cancelled_at.getTime() >= eventCancelledAt.getTime()
  );
}

export interface ChatAccessInput {
  userId: number;
  /** Compte supprimé (anonymisé) */
  deleted: boolean;
  timeline: ChatTimeline;
  organizationActive: boolean;
  principalId: number | null;
  isOrganizationMember: boolean;
  isCoOrganizer: boolean;
  hasVolunteerAccess: boolean;
  /** Exclusion événementielle (lot 7h) : prioritaire sur l'affectation, jamais sur l'équipe */
  excluded?: boolean;
}

export interface ChatPermissions {
  read: boolean;
  write: boolean;
  report: boolean;
  /** Annonces, épinglage, mention de tâche et @Tous (principal et co-organisateurs) */
  announce: boolean;
  pin: boolean;
  mentionGroups: boolean;
  /** Retrait de contenu, avertissement, traitement des signalements (lecture seule comprise) */
  moderate: boolean;
  /** Désignation et retrait des co-organisateurs, exclusion (7h) : principal seul */
  manageCoOrganizers: boolean;
  /** Transfert de la responsabilité principale : principal seul */
  transferPrincipal: boolean;
  /** Exclusion événementielle d'un bénévole (lot 7h) : principal seul, salon non expiré */
  exclude: boolean;
  viewParticipants: boolean;
}

export interface ChatAccess {
  role: ChatRole | null;
  permissions: ChatPermissions;
}

const NONE: ChatPermissions = {
  read: false,
  write: false,
  report: false,
  announce: false,
  pin: false,
  mentionGroups: false,
  moderate: false,
  manageCoOrganizers: false,
  transferPrincipal: false,
  exclude: false,
  viewParticipants: false,
};

export const TEAM_ROLES: readonly ChatRole[] = [
  'principal',
  'co_organizer',
  'manager',
];

/**
 * Rôle et permissions effectifs. `role` nul = aucun droit sur ce salon (404 côté API). Un rôle
 * avec `read` faux = salon expiré pour un ancien participant. L'admin n'a aucun accès libre :
 * seul son appartenance réelle à l'équipe ou une affectation compte.
 */
export function resolveChatAccess(input: ChatAccessInput): ChatAccess {
  if (input.deleted) return { role: null, permissions: NONE };
  const { state } = input.timeline;
  let role: ChatRole | null = null;
  if (input.principalId === input.userId) role = 'principal';
  else if (input.isCoOrganizer) role = 'co_organizer';
  else if (input.isOrganizationMember) role = 'manager';
  else if (
    input.hasVolunteerAccess &&
    !input.excluded &&
    state !== 'team_only' &&
    input.organizationActive
  )
    role = 'volunteer';
  if (!role) return { role: null, permissions: NONE };
  if (state === 'expired') return { role, permissions: NONE };

  // Coordination et modération : principal, co-organisateurs, propriétaire et gestionnaires
  const leads = role !== 'volunteer';
  // Association archivée ou suspendue : équipe en lecture seule, bénévoles sans accès
  const writable =
    (state === 'open' || state === 'team_only') && input.organizationActive;
  return {
    role,
    permissions: {
      read: true,
      write: writable,
      report: true,
      announce: leads && writable,
      pin: leads && writable,
      mentionGroups: leads && writable,
      moderate: leads,
      manageCoOrganizers: role === 'principal',
      transferPrincipal: role === 'principal',
      exclude: role === 'principal',
      viewParticipants: true,
    },
  };
}
