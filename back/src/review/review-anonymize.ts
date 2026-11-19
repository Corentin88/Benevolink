import type { Prisma } from 'prisma/generated/prisma/client';

/**
 * Lot 6c — anonymisation d'un compte, DANS la transaction de suppression :
 *  - évaluations reçues comme bénévole (jamais publiques, sans valeur ensuite) supprimées avec
 *    leurs versions, réponse, signalements et journal (cascade) ;
 *  - ses avis sur les associations conservés pour la réputation de l'association, sans auteur
 *    ni lien vers le compte (déjà anonymes publiquement) ;
 *  - identité effacée partout ailleurs (auteur d'évaluation au nom d'une association, réponses,
 *    versions, signalements — explication retirée —, décisions, journal de modération).
 */
export async function anonymizeReviews(
  tx: Prisma.TransactionClient,
  userId: number,
) {
  await tx.review.deleteMany({
    where: { direction: 'volunteer_review', volunteer_id: userId },
  });
  // Versions intermédiaires de ses propres avis (brouillons personnels, consultables par les
  // seuls admins) : supprimées, seule la version déposée en dernier reste.
  await tx.review_revision.deleteMany({
    where: {
      author_id: userId,
      review: { direction: 'organization_review', volunteer_id: userId },
    },
  });
  await tx.review.updateMany({
    where: { volunteer_id: userId },
    data: { volunteer_id: null },
  });
  await tx.review.updateMany({
    where: { author_id: userId },
    data: { author_id: null },
  });
  await tx.review_revision.updateMany({
    where: { author_id: userId },
    data: { author_id: null },
  });
  await tx.review_response.updateMany({
    where: { author_id: userId },
    data: { author_id: null },
  });
  await tx.review_response_revision.updateMany({
    where: { author_id: userId },
    data: { author_id: null },
  });
  await tx.review_report.updateMany({
    where: { reporter_id: userId },
    // Clé d'unicité (contient l'identifiant du compte) retirée ; signalement ouvert conservé
    data: { reporter_id: null, explanation: null, open_key: null },
  });
  await tx.review_report.updateMany({
    where: { decided_by_id: userId },
    data: { decided_by_id: null },
  });
  await tx.review_moderation.updateMany({
    where: { actor_id: userId },
    data: { actor_id: null },
  });
  await tx.review_window.updateMany({
    where: { volunteer_id: userId },
    data: { volunteer_id: null },
  });
}
