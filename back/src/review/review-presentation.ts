import type { Prisma } from 'prisma/generated/prisma/client';
import { fromColumns } from './review-rules';

/**
 * Présentation des évaluations (lot 6c) : sélections communes et vues de l'auteur, du
 * destinataire et du contenu public. Fonctions pures, partagées par ReviewService (dépôt,
 * lecture unitaire) et ReviewQueryService (listes).
 */
/** Mois de publication seul : aucune date précise ni événement côté public (réidentification). */
export const monthOf = (d: Date | null) =>
  d ? d.toISOString().slice(0, 7) : null;

export const REVIEW_SELECT = {
  id: true,
  window_id: true,
  direction: true,
  organization_id: true,
  volunteer_id: true,
  author_id: true,
  criterion_1: true,
  criterion_2: true,
  criterion_3: true,
  comment: true,
  status: true,
  version: true,
  submitted_at: true,
  updated_at: true,
  published_at: true,
  hidden_at: true,
} as const;

export type ReviewRow = Prisma.reviewGetPayload<{
  select: typeof REVIEW_SELECT;
}>;

export const RESPONSE_SELECT = {
  id: true,
  body: true,
  version: true,
  hidden_at: true,
  created_at: true,
  updated_at: true,
} as const;

export function presentContent(r: ReviewRow) {
  const criteria = fromColumns(r.direction, r);
  return {
    criteria,
    overall: (r.criterion_1 + r.criterion_2 + r.criterion_3) / 3,
    comment: r.comment,
  };
}

export function presentResponse(
  response: Prisma.review_responseGetPayload<{
    select: typeof RESPONSE_SELECT;
  }> | null,
  full: boolean,
) {
  if (!response) return null;
  if (response.hidden_at && !full) return { hidden: true as const };
  return {
    id: response.id,
    body: response.body,
    version: response.version,
    hidden: response.hidden_at !== null,
    createdAt: response.created_at,
    updatedAt: response.updated_at,
  };
}

export function authorView(
  r: ReviewRow & {
    window: { deadline_at: Date };
    response: Prisma.review_responseGetPayload<{
      select: typeof RESPONSE_SELECT;
    }> | null;
  },
) {
  return {
    id: r.id,
    direction: r.direction,
    status: r.status,
    version: r.version,
    ...presentContent(r),
    submittedAt: r.submitted_at,
    updatedAt: r.updated_at,
    publishedAt: r.published_at,
    deadlineAt: r.window.deadline_at,
    response:
      r.status === 'published' || r.status === 'hidden'
        ? presentResponse(r.response, false)
        : null,
  };
}

/** Vue du destinataire : contenu seulement une fois publié ; masqué = état seul. */
export function recipientView(
  r: ReviewRow & {
    response: Prisma.review_responseGetPayload<{
      select: typeof RESPONSE_SELECT;
    }> | null;
  },
) {
  if (r.status === 'hidden')
    return { id: r.id, direction: r.direction, status: r.status };
  if (r.status !== 'published') return null;
  return {
    id: r.id,
    direction: r.direction,
    status: r.status,
    ...presentContent(r),
    publishedAt: r.published_at,
    response: presentResponse(r.response, true),
  };
}
