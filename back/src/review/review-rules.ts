import type {
  review_direction,
  review_status,
} from 'prisma/generated/prisma/enums';

/**
 * Lot 6c — évaluations réciproques (BL-EVAL-01..04). Règles pures, sans accès base.
 * Indépendantes du karma et des badges : aucune note ne produit de point, de sanction, de badge,
 * de classement ni de refus automatique de candidature.
 */

/** Délai de dépôt : 30 jours à compter de l'ouverture de la fenêtre, jamais prolongé. */
export const REVIEW_WINDOW_DAYS = 30;
export const REVIEW_TEXT_MAX = 1000;
export const DAY_MS = 86_400_000;

/** Critères, dans l'ordre des colonnes criterion_1..3. */
export const CRITERIA = {
  volunteer_review: ['punctuality', 'communication', 'commitment'],
  organization_review: ['organization', 'welcome', 'communication'],
} as const satisfies Record<review_direction, readonly string[]>;

export type Scores = Record<string, number>;

export const toColumns = (direction: review_direction, scores: Scores) => {
  const [a, b, c] = CRITERIA[direction];
  return {
    criterion_1: scores[a],
    criterion_2: scores[b],
    criterion_3: scores[c],
  };
};

export const fromColumns = (
  direction: review_direction,
  row: { criterion_1: number; criterion_2: number; criterion_3: number },
): Scores => {
  const [a, b, c] = CRITERIA[direction];
  return { [a]: row.criterion_1, [b]: row.criterion_2, [c]: row.criterion_3 };
};

export const isValidScore = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;

/**
 * Ouverture de la fenêtre : la clôture de l'événement, ou la première validation éligible de
 * présence si elle est postérieure. Calculée une seule fois (fenêtre créée puis figée).
 */
export function windowBounds(closedAt: Date, firstValidationAt: Date) {
  const opened = new Date(
    Math.max(closedAt.getTime(), firstValidationAt.getTime()),
  );
  return {
    opened_at: opened,
    deadline_at: new Date(opened.getTime() + REVIEW_WINDOW_DAYS * DAY_MS),
  };
}

/** État dérivé : invalidée > masquée > publiée > en attente de révélation. */
export function deriveStatus(
  eligible: boolean,
  review: { published_at: Date | null; hidden_at: Date | null },
): review_status {
  if (!eligible) return 'invalidated';
  if (review.hidden_at) return 'hidden';
  return review.published_at ? 'published' : 'pending';
}

/**
 * Révélation due : déjà faite, échéance atteinte, ou les deux parties ont déposé leur avis.
 * Une fenêtre non éligible ne publie rien (ses avis restent invalidés).
 */
export function revealDue(
  window: { revealed_at: Date | null; deadline_at: Date },
  directions: review_direction[],
  now: Date,
) {
  return (
    window.revealed_at !== null ||
    window.deadline_at.getTime() <= now.getTime() ||
    (directions.includes('volunteer_review') &&
      directions.includes('organization_review'))
  );
}

export interface ReputationRow {
  count: number;
  avg1: number | null;
  avg2: number | null;
  avg3: number | null;
}

/**
 * Agrégat : moyenne de chaque critère, moyenne globale à poids égaux, nombre d'avis. Valeurs
 * non arrondies (arrondi à l'affichage seulement) ; aucun avis = notes nulles, jamais zéro.
 */
export function summarize(direction: review_direction, row?: ReputationRow) {
  const count = row?.count ?? 0;
  const [a, b, c] = CRITERIA[direction];
  if (!row || count === 0)
    return {
      count: 0,
      overall: null,
      criteria: { [a]: null, [b]: null, [c]: null },
    };
  const values = [row.avg1, row.avg2, row.avg3].map((v) => Number(v));
  return {
    count,
    overall: (values[0] + values[1] + values[2]) / 3,
    criteria: { [a]: values[0], [b]: values[1], [c]: values[2] },
  };
}

export type ReputationSummary = ReturnType<typeof summarize>;

/**
 * État explicite du dépôt d'une évaluation par une partie (lot 6e), calculé par l'API : le
 * front n'a plus à deviner. Ne décrit QUE l'avis de la partie qui consulte, jamais celui de
 * l'autre (aucune fuite avant révélation).
 *  - can_submit : dépôt possible ;
 *  - editable : déposée, modifiable jusqu'à la révélation ;
 *  - submitted : déposée, plus modifiable (révélée, masquée ou délai écoulé) ;
 *  - expired : délai écoulé sans dépôt ;
 *  - own_organization : le bénévole gère l'association (aucune auto-évaluation) ;
 *  - self : le membre de l'équipe est le bénévole évalué (aucune auto-évaluation) ;
 *  - not_eligible : participation non retenue (correction de présence).
 */
export type SubmitState =
  | 'can_submit'
  | 'editable'
  | 'submitted'
  | 'expired'
  | 'own_organization'
  | 'self'
  | 'not_eligible';

export function submitState(input: {
  eligible: boolean;
  deadlineAt: Date;
  now: Date;
  /** Statut de l'avis de la partie qui consulte (null : aucun) */
  ownStatus: string | null;
  /** Empêchement propre à la partie (auto-évaluation) */
  blocked: 'own_organization' | 'self' | null;
}): SubmitState {
  const open = input.eligible && input.deadlineAt > input.now;
  if (!input.eligible) return 'not_eligible';
  if (input.ownStatus !== null)
    return open && input.ownStatus === 'pending' ? 'editable' : 'submitted';
  if (input.blocked) return input.blocked;
  return open ? 'can_submit' : 'expired';
}
