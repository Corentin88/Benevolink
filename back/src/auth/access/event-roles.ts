/**
 * Rôles et capacités événementiels (lot 7a) — source unique des autorisations par événement.
 * Fonctions pures : aucune dépendance Prisma.
 *
 *  - membre de l'association (propriétaire / gestionnaire) : toutes les capacités métier
 *    existantes sur les événements de l'association, plus l'animation du salon ;
 *  - délégué de l'événement (co-organisateur actif, ou principal devenu tel par transfert sans
 *    être membre) : capacités de coordination de CET événement seulement ;
 *  - organisateur principal effectif : en plus, fonctions réservées (co-organisateurs,
 *    transfert, exclusion au 7h).
 * Une délégation n'accorde jamais : modification générale, publication, report global,
 * clôture, annulation ou suppression de l'événement, gestion de l'association, autres
 * événements. Les interdictions métier (auto-décision, auto-pointage, auto-évaluation)
 * restent contrôlées par chaque service.
 */

export type EventCapability =
  /** Informations, publication, report global, clôture, annulation, suppression */
  | 'edit'
  /** Missions, créneaux, report / annulation de créneau, reconfirmations */
  | 'tasks'
  /** Candidatures, listes d'attente, propositions, désistements, profils en contexte */
  | 'applications'
  /** Pointage, corrections, justifications */
  | 'attendance'
  /** Évaluation des bénévoles de l'événement */
  | 'reviews'
  /** Salon : annonces, épinglage, mentions collectives, modération */
  | 'chat_lead'
  /** Réservé au principal : désignation / retrait des co-organisateurs */
  | 'co_organizers'
  /** Réservé au principal : transfert de la responsabilité principale */
  | 'principal_transfer'
  /** Réservé au principal (lot 7h) : exclusion d'un bénévole */
  | 'exclusion';

export const MEMBER_CAPABILITIES: readonly EventCapability[] = [
  'edit',
  'tasks',
  'applications',
  'attendance',
  'reviews',
  'chat_lead',
];

export const DELEGATE_CAPABILITIES: readonly EventCapability[] = [
  'tasks',
  'applications',
  'attendance',
  'reviews',
  'chat_lead',
];

export const PRINCIPAL_CAPABILITIES: readonly EventCapability[] = [
  'co_organizers',
  'principal_transfer',
  'exclusion',
];

export interface EventRoleInput {
  userId: number;
  isMember: boolean;
  isCoOrganizer: boolean;
  principalId: number | null;
}

/** Capacités effectives d'un compte sur un événement (admin traité à part, sans délégation). */
export function eventCapabilities(input: EventRoleInput): Set<EventCapability> {
  const caps = new Set<EventCapability>();
  const principal = input.principalId === input.userId;
  if (input.isMember) MEMBER_CAPABILITIES.forEach((c) => caps.add(c));
  if (input.isCoOrganizer || principal)
    DELEGATE_CAPABILITIES.forEach((c) => caps.add(c));
  if (principal) PRINCIPAL_CAPABILITIES.forEach((c) => caps.add(c));
  return caps;
}

/**
 * Organisateur principal effectif. Principal membre : effectif tant qu'il est propriétaire ou
 * gestionnaire, sinon repli sur le propriétaire. Principal délégué (transfert accepté par un
 * co-organisateur non membre) : effectif sans condition d'appartenance. Compte anonymisé :
 * principal effacé, repli sur le propriétaire. Événement sans association : aucun principal.
 */
export function effectivePrincipalId(
  storedPrincipalId: number | null,
  delegated: boolean,
  ownerId: number | null,
  managerIds: readonly number[],
): number | null {
  if (ownerId === null) return null;
  if (storedPrincipalId === null) return ownerId;
  if (
    delegated ||
    storedPrincipalId === ownerId ||
    managerIds.includes(storedPrincipalId)
  )
    return storedPrincipalId;
  return ownerId;
}
