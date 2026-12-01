/**
 * Options transactionnelles par défaut (chantier C2).
 *
 * - READ COMMITTED : les invariants reposent sur les verrous de ligne (SELECT … FOR UPDATE) ;
 *   chaque lecture faite après un verrou voit le dernier état validé. En REPEATABLE READ,
 *   MariaDB 12 (détection d'instantané) rejette en 1020 une écriture sur une ligne modifiée
 *   depuis la première lecture, même quand la règle métier est respectée.
 * - maxWait : attente maximale d'une connexion libre pour OUVRIR la transaction.
 * - timeout : durée maximale d'une transaction interactive (au-delà : P2028, annulation).
 *
 * Aucune configuration globale de MariaDB n'est modifiée : le niveau est fixé par transaction.
 */
export const TX_DEFAULTS = {
  isolationLevel: 'ReadCommitted',
  maxWait: 5_000,
  timeout: 15_000,
} as const;

/**
 * Files traitées en arrière-plan (réévaluations karma / badges d'une association) : plus de
 * travail par transaction (faits, attributions, notifications d'équipe), aucun utilisateur
 * en attente de la réponse ; un échec est réessayé par la file persistante.
 */
export const BACKGROUND_TX = {
  maxWait: 10_000,
  timeout: 30_000,
} as const;
