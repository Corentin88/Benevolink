import type { Prisma } from 'prisma/generated/prisma/client';

/**
 * Suppression du compte (6.14) : les nouvelles données privées du lot 8 sont effacées (favoris,
 * suivis, lieux, recherches enregistrées et leur état d'alerte, historique, préférences). Les
 * photos d'événement déposées restent à l'événement, sans auteur. Aucune donnée personnelle
 * de découverte n'est conservée.
 */
export async function anonymizeDiscovery(
  tx: Prisma.TransactionClient,
  userId: number,
) {
  await tx.favorite_event.deleteMany({ where: { user_id: userId } });
  await tx.favorite_slot.deleteMany({ where: { user_id: userId } });
  await tx.organization_follow.deleteMany({ where: { user_id: userId } });
  await tx.user_place.deleteMany({ where: { user_id: userId } });
  await tx.saved_search.deleteMany({ where: { user_id: userId } });
  await tx.search_history.deleteMany({ where: { user_id: userId } });
  await tx.discovery_preference.deleteMany({ where: { user_id: userId } });
  await tx.event_media.updateMany({
    where: { uploader_id: userId },
    data: { uploader_id: null },
  });
}
