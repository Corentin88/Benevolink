import type { Prisma } from 'prisma/generated/prisma/client';

export type AdminEntity = 'badge_definition' | 'skill_category' | 'task_preset';

/**
 * Journal en ajout seul des actions d'administration du catalogue (lot 6d.4), écrit dans la
 * même transaction que la modification : jamais de modification sans trace.
 */
export function logAdminAction(
  db: Pick<Prisma.TransactionClient, 'admin_action_log'>,
  entry: {
    actorId: number;
    entity: AdminEntity;
    key: string | number;
    action: string;
    details?: Prisma.InputJsonValue;
  },
) {
  return db.admin_action_log.create({
    data: {
      actor_id: entry.actorId,
      entity: entry.entity,
      entity_key: String(entry.key),
      action: entry.action,
      details: entry.details,
      created_at: new Date(),
    },
  });
}

/** Historique d'une entité (le plus récent d'abord), sans identité autre que l'admin auteur. */
export async function adminHistory(
  db: Pick<Prisma.TransactionClient, 'admin_action_log' | 'user'>,
  entity: AdminEntity,
  key: string | number,
) {
  const rows = await db.admin_action_log.findMany({
    where: { entity, entity_key: String(key) },
    orderBy: { id: 'desc' },
    take: 50,
  });
  const ids = [
    ...new Set(rows.map((r) => r.actor_id).filter((id): id is number => !!id)),
  ];
  const people = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          profil: { select: { first_name: true, last_name: true } },
        },
      })
    : [];
  const name = new Map(
    people.map((p) => [
      p.id,
      p.profil[0]
        ? `${p.profil[0].first_name} ${p.profil[0].last_name}`.trim()
        : `Administrateur n°${p.id}`,
    ]),
  );
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    details: r.details,
    actor: r.actor_id
      ? {
          id: r.actor_id,
          name: name.get(r.actor_id) ?? `Compte n°${r.actor_id}`,
        }
      : null,
    createdAt: r.created_at,
  }));
}
