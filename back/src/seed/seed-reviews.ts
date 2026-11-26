/**
 * Évaluations réciproques par les services réels (6c) sur les fenêtres OUVERTES par le cycle de
 * vie : avis publiés (les deux déposés), en attente de révélation, réponses, contestations.
 * Les fenêtres échues (clôture > 30 jours) sont révélées par `ReviewService.processDue`.
 */
import { ReviewModerationService } from 'src/review/review-moderation.service';
import { ReviewService } from 'src/review/review.service';
import { deciderFor } from './seed-applications';
import type { SeedContext } from './seed-context';

const ORG_COMMENTS = [
  'Accueil chaleureux et consignes très claires, merci à toute l’équipe !',
  'Bonne organisation, un peu d’attente au début pour récupérer les badges.',
  'Super ambiance, je reviendrai avec plaisir.',
  'Le café et le repas étaient bienvenus. Briefing un peu rapide.',
  undefined,
];
const VOLUNTEER_COMMENTS = [
  'Bénévole ponctuel et très impliqué, merci !',
  'Très bon contact avec le public.',
  'Arrivé en retard mais efficace ensuite.',
  undefined,
];

export async function seedReviews(ctx: SeedContext) {
  const reviews = ctx.get(ReviewService);
  const moderation = ctx.get(ReviewModerationService);
  const zoe = ctx.user('zoe.guerin');
  const windows = await ctx.prisma.review_window.findMany({
    where: {
      eligible: true,
      revealed_at: null,
      deadline_at: { gt: ctx.now },
      volunteer_id: { not: null },
    },
    select: { id: true, event_id: true, volunteer_id: true },
    orderBy: { id: 'asc' },
  });
  const counts = { both: 0, team: 0, volunteer: 0 };
  for (const w of windows) {
    const e = ctx.events.find((x) => x.id === w.event_id);
    if (!e) continue;
    const volunteerId = w.volunteer_id!;
    const roll = w.volunteer_id === zoe.id ? 0 : ctx.rng.next();
    const team = roll < 0.75;
    const volunteer = roll < 0.55 || (roll >= 0.75 && roll < 0.85);
    const score = () => ctx.rng.pick([3, 4, 4, 5, 5, 5]);
    if (team) {
      const ok = await ctx.attempt(`avis bénévole ${w.id}`, () =>
        reviews.submitVolunteerReview(
          e.id,
          volunteerId,
          {
            punctuality: score(),
            communication: score(),
            commitment: score(),
            comment: ctx.rng.pick(VOLUNTEER_COMMENTS),
          },
          ctx.auth(deciderFor(ctx, e, volunteerId)),
        ),
      );
      if (!ok) continue;
    }
    if (volunteer)
      await ctx.attempt(`avis association ${w.id}`, () =>
        reviews.submitOrganizationReview(
          e.id,
          {
            organization: score(),
            welcome: score(),
            communication: score(),
            comment: ctx.rng.pick(ORG_COMMENTS),
          },
          ctx.auth(volunteerId),
        ),
      );
    if (team && volunteer) counts.both++;
    else if (team) counts.team++;
    else if (volunteer) counts.volunteer++;
  }
  ctx.note(
    'Évaluations',
    `${windows.length} fenêtres ouvertes : ${counts.both} avec les deux avis (publiés), ${counts.team} avis d’équipe et ${counts.volunteer} avis de bénévole en attente de révélation.`,
  );

  // Réponses : l'association répond à des avis publiés, Zoé répond à une évaluation reçue
  const published = await ctx.prisma.review.findMany({
    where: { status: 'published' },
    select: {
      id: true,
      direction: true,
      volunteer_id: true,
      window: { select: { event_id: true } },
    },
    orderBy: { id: 'asc' },
  });
  const orgReviews = published.filter(
    (r) => r.direction === 'organization_review',
  );
  for (const r of orgReviews.slice(0, 4)) {
    const e = ctx.events.find((x) => x.id === r.window.event_id)!;
    await ctx.attempt('réponse association', () =>
      moderation.respond(
        r.id,
        {
          body: 'Merci pour votre retour, nous en tenons compte pour la prochaine édition !',
        },
        ctx.auth(deciderFor(ctx, e, r.volunteer_id ?? -1)),
      ),
    );
  }
  const zoeReview = published.find(
    (r) => r.direction === 'volunteer_review' && r.volunteer_id === zoe.id,
  );
  if (zoeReview)
    await ctx.attempt('réponse bénévole', () =>
      moderation.respond(
        zoeReview.id,
        { body: 'Merci, ce fut un plaisir de participer !' },
        ctx.auth(zoe.id),
      ),
    );

  // Contestation d'un avis par l'équipe (file de modération des administrateurs)
  const contested = orgReviews[5] ?? orgReviews[orgReviews.length - 1];
  if (contested) {
    const e = ctx.events.find((x) => x.id === contested.window.event_id)!;
    await ctx.attempt('contestation avis', () =>
      moderation.report(
        { reviewId: contested.id },
        {
          reason: 'inaccurate',
          explanation: 'Ce bénévole n’était pas présent au créneau décrit.',
        },
        ctx.auth(deciderFor(ctx, e, contested.volunteer_id ?? -1)),
      ),
    );
    ctx.note(
      'Évaluations',
      `Contestation OUVERTE de l’avis ${contested.id} par l’équipe (admin : /admin/moderation).`,
    );
  }
  // Signalement d'une réponse d'association par le bénévole évalué
  const response = await ctx.prisma.review_response.findFirst({
    where: { review: { direction: 'organization_review' } },
    select: { id: true, review: { select: { volunteer_id: true } } },
  });
  if (response?.review.volunteer_id)
    await ctx.attempt('signalement réponse', () =>
      moderation.report(
        { responseId: response.id },
        { reason: 'abusive', explanation: 'Ton de la réponse déplacé.' },
        ctx.auth(response.review.volunteer_id!),
      ),
    );
}
