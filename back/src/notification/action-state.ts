import type { Prisma } from 'prisma/generated/prisma/client';
import type { notification_kind } from 'prisma/generated/prisma/enums';

type Db = Pick<
  Prisma.TransactionClient,
  | 'user_apply_task'
  | 'assignment_withdrawal'
  | 'attendance_claim'
  | 'waitlist_offer'
  | 'assignment_reconfirmation'
  | 'organization_invitation'
  | 'organization_ownership_transfer'
  | 'review_window'
  | 'event_principal_transfer'
>;

export interface ActionRef {
  id: number;
  kind: notification_kind;
  resource_id: number;
  dedupe_key: string;
}

/**
 * Notifications appelant une action (lot 5d). Une notification ancienne reste dans
 * l'historique, mais l'action n'est présentée comme réalisable que tant que la ressource est
 * encore en attente ; un e-mail d'action devenu sans objet n'est plus envoyé.
 */
export const ACTION_KINDS: ReadonlySet<notification_kind> = new Set([
  'application_received',
  'late_withdrawal_review',
  'attendance_claim_received',
  'waitlist_offer',
  'waitlist_offer_reminder',
  'reconfirmation_requested',
  'organization_invitation',
  'organization_transfer_requested',
  'review_available',
  // Lot 7f : transfert de la responsabilité principale en attente de réponse
  'principal_transfer_requested',
] as notification_kind[]);

/** Identifiant de la ressource : clé de déduplication pour les notifications d'association. */
const targetId = (n: ActionRef) =>
  n.kind === 'organization_invitation' ||
  n.kind === 'organization_transfer_requested'
    ? Number(n.dedupe_key.split(':')[1])
    : n.resource_id;

const ids = (refs: ActionRef[], kinds: notification_kind[]) => [
  ...new Set(
    refs
      .filter((r) => kinds.includes(r.kind))
      .map(targetId)
      .filter(Number.isInteger),
  ),
];

/** Notifications (parmi `refs`) dont l'action est encore possible ; requêtes groupées par type. */
export async function openActionIds(
  db: Db,
  refs: ActionRef[],
  now = new Date(),
): Promise<Set<number>> {
  const actions = refs.filter((r) => ACTION_KINDS.has(r.kind));
  if (actions.length === 0) return new Set();
  const pick = async (
    kinds: notification_kind[],
    load: (ids: number[]) => Promise<{ id: number }[]>,
  ) => {
    const wanted = ids(actions, kinds);
    const open = new Set(
      wanted.length ? (await load(wanted)).map((r) => r.id) : [],
    );
    return actions
      .filter((r) => kinds.includes(r.kind) && open.has(targetId(r)))
      .map((r) => r.id);
  };
  const select = { id: true } as const;
  const groups = await Promise.all([
    pick(['application_received'], (id) =>
      db.user_apply_task.findMany({
        where: { id: { in: id }, state: 'in_progress' },
        select,
      }),
    ),
    pick(['late_withdrawal_review'], (id) =>
      db.assignment_withdrawal.findMany({
        where: { id: { in: id }, status: 'pending_review' },
        select,
      }),
    ),
    pick(['attendance_claim_received'], (id) =>
      db.attendance_claim.findMany({
        where: { id: { in: id }, status: 'open' },
        select,
      }),
    ),
    pick(['waitlist_offer', 'waitlist_offer_reminder'], (id) =>
      db.waitlist_offer.findMany({
        where: {
          id: { in: id },
          status: 'pending',
          expires_at: { gt: now },
          slot: { start: { gt: now } },
        },
        select,
      }),
    ),
    pick(['reconfirmation_requested'], (id) =>
      db.assignment_reconfirmation.findMany({
        where: {
          id: { in: id },
          status: 'pending',
          respond_before: { gt: now },
        },
        select,
      }),
    ),
    pick(['organization_invitation'], (id) =>
      db.organization_invitation.findMany({
        where: {
          id: { in: id },
          accepted_at: null,
          declined_at: null,
          revoked_at: null,
          expires_at: { gt: now },
        },
        select,
      }),
    ),
    pick(['organization_transfer_requested'], (id) =>
      db.organization_ownership_transfer.findMany({
        where: { id: { in: id }, status: 'pending' },
        select,
      }),
    ),
    pick(['principal_transfer_requested'], (id) =>
      db.event_principal_transfer.findMany({
        where: { id: { in: id }, status: 'pending' },
        select,
      }),
    ),
  ]);
  return new Set([...groups.flat(), ...(await openReviews(db, actions, now))]);
}

/**
 * « Évaluation disponible » (lot 6c, `resource_id` = fenêtre) : côté bénévole (`review-available:`),
 * ouverte tant que la fenêtre est éligible, non échue et sans avis sur l'association ; côté
 * équipe (`review-available-event:`), tant qu'un bénévole de l'événement reste à évaluer.
 */
async function openReviews(db: Db, actions: ActionRef[], now: Date) {
  const refs = actions.filter((r) => r.kind === 'review_available');
  if (refs.length === 0) return [];
  const team = (r: ActionRef) =>
    r.dedupe_key.startsWith('review-available-event:');
  const load = (
    list: ActionRef[],
    where: Prisma.review_windowWhereInput,
  ): Promise<{ id: number }[]> =>
    list.length
      ? db.review_window.findMany({
          where: { id: { in: [...new Set(list.map(targetId))] }, ...where },
          select: { id: true },
        })
      : Promise.resolve([]);
  const toVolunteer = refs.filter((r) => !team(r));
  const toTeam = refs.filter(team);
  const [own, event] = await Promise.all([
    load(toVolunteer, {
      eligible: true,
      deadline_at: { gt: now },
      reviews: { none: { direction: 'organization_review' } },
    }),
    load(toTeam, {
      event: {
        review_windows: {
          some: {
            eligible: true,
            deadline_at: { gt: now },
            volunteer_id: { not: null },
            reviews: { none: { direction: 'volunteer_review' } },
          },
        },
      },
    }),
  ]);
  const openOwn = new Set(own.map((w) => w.id));
  const openTeam = new Set(event.map((w) => w.id));
  return refs
    .filter((r) => (team(r) ? openTeam : openOwn).has(targetId(r)))
    .map((r) => r.id);
}
