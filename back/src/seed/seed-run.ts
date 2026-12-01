/**
 * Orchestration de la seed de recette, en une passe. L'ordre suit le temps métier : référentiels,
 * comptes, associations, suivis, événements, historique passé, présences, clôtures (cycle de vie
 * réel), évaluations, candidatures à venir et scénarios, chat, découverte, images, comptes
 * particuliers (suspension, suppression), états finaux des associations, dernier passage.
 */
import { AccountDeletionService } from 'src/account/account-deletion.service';
import { ApplicationService } from 'src/application/application.service';
import { BadgeService } from 'src/badge/badge.service';
import { EventLifecycleService } from 'src/event/event-lifecycle.service';
import { KarmaService } from 'src/karma/karma.service';
import { ReviewService } from 'src/review/review.service';
import { ReconfirmationService } from 'src/schedule/reconfirmation.service';
import { SavedSearchService } from 'src/discovery/saved-search.service';
import {
  seedFutureApplications,
  seedPastAssignments,
} from './seed-applications';
import {
  seedAttendance,
  seedClaims,
  seedCorrections,
  seedLastMinute,
  seedTodayStarted,
} from './seed-attendance';
import { seedCatalog } from './seed-catalog';
import { seedChat } from './seed-chat';
import { seedDiscovery, seedFollows } from './seed-discovery';
import { eventsOf, seedEvents } from './seed-events';
import { seedImages } from './seed-images';
import { finalizeOrganizations, seedOrganizations } from './seed-organizations';
import { writeReport } from './seed-report';
import { seedReviews } from './seed-reviews';
import {
  seedPreparedRefusals,
  seedWaitlists,
  seedWithdrawals,
} from './seed-scenarios';
import {
  seedCancellations,
  seedDelegation,
  seedSchedule,
} from './seed-schedule';
import { ADMIN_ACCOUNTS, seedAdmins, seedUsers } from './seed-users';
import { DOMAINS, SKILLS } from './seed-data';
import { ORGS } from './seed-data-orgs';
import { PERSONAS } from './seed-personas';
import { SEED_DOMAIN, type SeedContext } from './seed-context';

/** Un passage du cycle de vie (mêmes étapes que `EventLifecycleService`, planificateur coupé). */
export async function lifecyclePass(ctx: SeedContext) {
  await ctx.get(ReconfirmationService).expireDue();
  await ctx.get(ApplicationService).expireOffers();
  await ctx.get(EventLifecycleService).syncTimeBasedStatuses();
  await ctx.get(KarmaService).processPendingOrganizationSyncs();
  await ctx.get(BadgeService).processPendingEventSyncs();
  await ctx.get(ReviewService).processDue();
}

/** Tables suivies par la progression (lignes créées par étape). */
const TRACKED = [
  'user',
  'organization',
  'event',
  'task',
  'task_slot',
  'user_apply_task',
  'task_assign',
  'attendance_record',
  'karma_entry',
  'badge_award',
  'review',
  'chat_message',
  'chat_attachment',
  'notification',
  'image_asset',
  'event_media',
] as const;

async function trackedCounts(ctx: SeedContext) {
  const rows = await ctx.prisma.$queryRawUnsafe<{ t: string; n: bigint }[]>(
    TRACKED.map((t) => `SELECT '${t}' AS t, COUNT(*) AS n FROM \`${t}\``).join(
      ' UNION ALL ',
    ),
  );
  return new Map(rows.map((r) => [r.t, Number(r.n)]));
}

/**
 * Progression lisible : étape, volume prévu, lignes créées, durée, refus. Chaque étape vérifie
 * l'échéance (SEED_TIMEOUT_MINUTES) avant de commencer.
 */
async function step<T>(
  ctx: SeedContext,
  label: string,
  planned: string,
  fn: () => Promise<T>,
): Promise<T> {
  ctx.checkDeadline();
  const t0 = Date.now();
  const before = await trackedCounts(ctx);
  const warningsBefore = ctx.warnings.length;
  console.log(`▶ ${label} — prévu : ${planned}`);
  const result = await fn();
  const after = await trackedCounts(ctx);
  const created = [...after]
    .map(([t, n]) => [t, n - (before.get(t) ?? 0)] as const)
    .filter(([, d]) => d !== 0)
    .map(([t, d]) => `${t} ${d > 0 ? '+' : ''}${d}`)
    .join(', ');
  console.log(
    `✓ ${label} — ${Math.round((Date.now() - t0) / 1000)} s — créés : ${created || 'aucune ligne suivie'} — refus : ${ctx.warnings.length - warningsBefore}`,
  );
  return result;
}

/** Suspension individuelle (7i) : historique + compte bloqué, sans auteur administrateur. */
async function suspendAccount(ctx: SeedContext) {
  const kevin = ctx.user('kevin.girard');
  await ctx.prisma.$transaction([
    ctx.prisma.account_suspension.create({
      data: {
        user_id: kevin.id,
        active_user_id: kevin.id,
        reason: 'Recette : propos injurieux répétés dans plusieurs salons.',
        created_at: new Date(ctx.now.getTime() - ctx.days(2)),
      },
    }),
    ctx.prisma.user.update({
      where: { id: kevin.id },
      data: {
        suspended_at: new Date(ctx.now.getTime() - ctx.days(2)),
        refreshToken: null,
      },
    }),
  ]);
  ctx.note(
    'Comptes',
    'kevin.girard SUSPENDU : connexion refusée (403 ACCOUNT_SUSPENDED), levée depuis le panneau utilisateur admin.',
  );
}

/** Notifications d'information déjà consultées (environ la moitié), les actions restent non lues. */
async function markSomeRead(ctx: SeedContext) {
  const { count } = await ctx.prisma.notification.updateMany({
    where: {
      kind: {
        in: [
          'application_accepted',
          'application_denied',
          'badge_awarded',
          'review_published',
          'followed_organization_event',
          'organization_verification_changed',
          'chat_messages',
        ],
      },
      id: {
        in: (await ctx.prisma.notification.findMany({ select: { id: true } }))
          .map((n) => n.id)
          .filter((id) => id % 2 === 0),
      },
    },
    data: { read_at: ctx.now },
  });
  return count;
}

export async function runSeed(
  ctx: SeedContext,
  password: string,
  reportDir: string,
  database: string,
) {
  await step(
    ctx,
    'référentiels (domaines, compétences, catégories, badges)',
    `${DOMAINS.length} domaines, ${SKILLS.length} compétences`,
    () => seedCatalog(ctx),
  );
  await step(
    ctx,
    'comptes',
    `${PERSONAS.length} personas + comptes générés (≈ 80)`,
    () => seedUsers(ctx, password),
  );
  await step(
    ctx,
    'administrateurs fictifs',
    `${ADMIN_ACCOUNTS.length} comptes admin @${SEED_DOMAIN}`,
    () => seedAdmins(ctx, password),
  );
  await step(
    ctx,
    'associations et suivis',
    `${ORGS.length} associations`,
    async () => {
      await seedOrganizations(ctx);
      await seedFollows(ctx);
    },
  );
  await step(
    ctx,
    'événements, missions et créneaux',
    '≈ 100 événements, 250 missions, 500 créneaux',
    () => seedEvents(ctx),
  );

  const recorded = await step(
    ctx,
    'historique : affectations passées, remplacements, présences',
    'créneaux passés remplis (1 à 5 bénévoles)',
    async () => {
      await seedTodayStarted(ctx, eventsOf(ctx, 'today'));
      await seedPastAssignments(ctx, eventsOf(ctx, 'past'));
      await seedLastMinute(ctx);
      return seedAttendance(ctx);
    },
  );
  await step(
    ctx,
    'cycle de vie : clôtures, karma, badges, fenêtres d’évaluation',
    'services réels (2 passages + réconciliation karma)',
    async () => {
      await lifecyclePass(ctx);
      // Karma des bénévoles : réconciliateur d'initialisation (karma-init) sur les faits validés
      await ctx.get(KarmaService).reconcileAll(false);
      await lifecyclePass(ctx);
      await seedCorrections(ctx, recorded);
      await seedClaims(ctx, recorded);
    },
  );
  await step(ctx, 'évaluations', 'fenêtres ouvertes', () => seedReviews(ctx));

  await step(
    ctx,
    'candidatures à venir et scénarios',
    '≈ 500 candidatures par les services + scénarios',
    async () => {
      const scenarioEvents = [
        'refuge-complet',
        'maraude-urgente',
        'festival-report',
      ];
      await seedFutureApplications(
        ctx,
        ctx.events.filter(
          (e) =>
            [
              'upcoming',
              'urgent',
              'full',
              'far',
              'today',
              'cancelled',
            ].includes(e.kind) && !scenarioEvents.includes(e.key),
        ),
      );
      await seedWaitlists(ctx);
      await seedWithdrawals(ctx);
      await seedPreparedRefusals(ctx);
      await seedSchedule(ctx);
      await seedDelegation(ctx);
      await seedCancellations(ctx);
    },
  );

  await step(
    ctx,
    'salons de discussion et modération',
    '16 salons animés',
    () => seedChat(ctx),
  );
  await step(
    ctx,
    'découverte (favoris, recherches, lieux, préférences)',
    '—',
    () => seedDiscovery(ctx),
  );
  await step(
    ctx,
    'images',
    'logos, couvertures, ≈ 1/3 des avatars, galeries',
    () => seedImages(ctx),
  );

  await step(
    ctx,
    'comptes particuliers et états finaux',
    '1 suspension, 1 anonymisation',
    async () => {
      await suspendAccount(ctx);
      const gabriel = ctx.user('gabriel.andre');
      if (
        await ctx.attempt('suppression de compte', () =>
          ctx.get(AccountDeletionService).deleteAccount(gabriel.id),
        )
      )
        ctx.note(
          'Comptes',
          'gabriel.andre ANONYMISÉ par le service de suppression (missions et évaluations conservées sans identité) ; connexion impossible.',
        );
      await finalizeOrganizations(ctx);
      await lifecyclePass(ctx);
      await ctx.get(SavedSearchService).processDue();
      const read = await markSomeRead(ctx);
      ctx.note(
        'Communication',
        `${read} notifications d’information marquées lues, les autres (dont les actions) restent non lues.`,
      );
    },
  );

  const report = await step(ctx, 'rapport', '1 fichier', () =>
    writeReport(ctx, reportDir, database),
  );
  return { ...report, warnings: ctx.warnings.length };
}
