import type { Prisma } from 'prisma/generated/prisma/client';
import { notify, type NotificationInput } from 'src/notification/notify';

type Tx = Prisma.TransactionClient;
type OrgNotice = Pick<
  NotificationInput,
  'kind' | 'title' | 'body' | 'link' | 'dedupeKey'
>;

/** Propriétaire et gestionnaires actifs d'une association. */
export async function organizationTeam(tx: Tx, organizationId: number) {
  const org = await tx.organization.findUnique({
    where: { id: organizationId },
    select: {
      name: true,
      user: { select: { id: true, deleted_at: true } },
      organization_manager: {
        select: { user: { select: { id: true, deleted_at: true } } },
      },
    },
  });
  if (!org) return { name: 'Association', ids: [] as number[] };
  const people = [org.user, ...org.organization_manager.map((m) => m.user)];
  return {
    name: org.name,
    ids: [...new Set(people.filter((u) => !u.deleted_at).map((u) => u.id))],
  };
}

export const organizationName = async (tx: Tx, id: number) =>
  (
    await tx.organization.findUniqueOrThrow({
      where: { id },
      select: { name: true },
    })
  ).name;

/**
 * Notifications internes du cycle de vie d'une association (lot 5c), écrites dans la
 * transaction métier. L'e-mail reste l'e-mail direct existant (ClubNotificationService) ;
 * seule la vérification, sans e-mail direct, passe par l'outbox (information facultative).
 */
export function organizationNotice(
  tx: Tx,
  organizationId: number,
  userIds: number[],
  notice: OrgNotice,
  actorId?: number,
) {
  return notify(
    tx,
    userIds.map((userId) => ({
      ...notice,
      userId,
      resourceType: 'organization',
      resourceId: organizationId,
      eventId: null,
    })),
    actorId,
  );
}
