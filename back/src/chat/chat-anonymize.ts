import type { Prisma } from 'prisma/generated/prisma/client';

/**
 * Anonymisation d'un compte (lot 7a) : désignations de co-organisateur closes (retrait
 * automatique, historique conservé) ; principal désigné effacé (le propriétaire en tient lieu) ;
 * transferts en attente annulés, compte retiré de l'historique des transferts.
 */
export async function anonymizeChatRoles(
  tx: Prisma.TransactionClient,
  userId: number,
) {
  await tx.event_co_organizer.updateMany({
    where: { active_user_id: userId },
    data: {
      active_user_id: null,
      removed_at: new Date(),
      removed_by_id: null,
      removal_reason: 'Compte supprimé',
    },
  });
  await tx.event.updateMany({
    where: { principal_organizer_id: userId },
    data: { principal_organizer_id: null, principal_delegated: false },
  });
  // Transferts : demandes en attente closes, compte retiré de l'historique
  await tx.event_principal_transfer.updateMany({
    where: {
      status: 'pending',
      OR: [{ from_user_id: userId }, { to_user_id: userId }],
    },
    data: {
      status: 'cancelled',
      open_event_id: null,
      responded_at: new Date(),
    },
  });
  await tx.event_principal_transfer.updateMany({
    where: { from_user_id: userId },
    data: { from_user_id: null },
  });
  await tx.event_principal_transfer.updateMany({
    where: { to_user_id: userId },
    data: { to_user_id: null },
  });
  // Lot 7b-7f : messages conservés sans auteur (identité, photo, karma et badges disparaissent
  // avec le compte) ; réactions, confirmations, mentions, lecture et préférences supprimées
  await tx.chat_message.updateMany({
    where: { author_id: userId },
    data: { author_id: null, client_id: null },
  });
  await tx.chat_pin.updateMany({
    where: { pinned_by_id: userId },
    data: { pinned_by_id: null },
  });
  await tx.chat_reaction.deleteMany({ where: { user_id: userId } });
  await tx.chat_announcement_ack.deleteMany({ where: { user_id: userId } });
  await tx.chat_mention.deleteMany({ where: { user_id: userId } });
  await tx.chat_member_state.deleteMany({ where: { user_id: userId } });
  await tx.chat_preference.deleteMany({ where: { user_id: userId } });
  // Lot 7g : fichiers joints conservés sans déposant ; téléversements non joints abandonnés
  // (supprimés du disque par le balayage des orphelins)
  await tx.chat_attachment.updateMany({
    where: { uploader_id: userId, message_id: null },
    data: { status: 'expired', deleted_at: new Date() },
  });
  await tx.chat_attachment.updateMany({
    where: { uploader_id: userId },
    data: { uploader_id: null },
  });
  // Lots 7h-7i : dossiers et décisions conservés (preuves nécessaires, fait métier), sans lien
  // identifiant vers le déclarant ; preuves dont il est l'auteur détachées (identité disparue avec
  // le compte), exclusions et suspensions conservées comme décisions
  await tx.chat_report.updateMany({
    where: { reporter_id: userId },
    data: { reporter_id: null, open_key: null },
  });
  await tx.chat_evidence.updateMany({
    where: { author_id: userId },
    data: { author_id: null },
  });
}
