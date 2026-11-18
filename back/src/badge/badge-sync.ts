import type { Prisma } from 'prisma/generated/prisma/client';
import { event_status } from 'prisma/generated/prisma/enums';
import type { Classification } from './badge-rules';

type Tx = Prisma.TransactionClient;

const CLOSED: event_status[] = [event_status.end, event_status.cancelled];

/**
 * Demande de réévaluation des badges d'un événement (lot 6b), écrite DANS la transaction métier
 * avec la demande de karma associatif (`KarmaService.requestOrganizationSync`) : même file
 * persistante, même principe (version, nouvel essai différé), traitement séparé — un échec des
 * badges ne bloque jamais le karma. Fige au passage la classification d'un événement clos.
 */
export async function requestBadgeSync(
  tx: Tx,
  eventId: number,
  now = new Date(),
) {
  await tx.$executeRaw`
    INSERT INTO badge_sync (event_id, requested_version, processed_version, requested_at, next_attempt_at, attempts)
    VALUES (${eventId}, 1, 0, ${now}, ${now}, 0)
    ON DUPLICATE KEY UPDATE requested_version = requested_version + 1,
      requested_at = VALUES(requested_at), next_attempt_at = VALUES(next_attempt_at),
      attempts = 0, last_error = NULL`;
  await freezeIfClosed(tx, eventId, now);
}

/**
 * Classification vivante : domaines de l'événement ; catégories de chaque tâche = catégorie(s)
 * de mission choisies par l'organisateur (`task_skill_category`, identifiants du catalogue),
 * anciennes classifications comprises. Les compétences recherchées n'en font JAMAIS partie.
 */
async function liveClassification(
  tx: Tx,
  eventId: number,
): Promise<Classification> {
  const [domains, tasks] = await Promise.all([
    tx.event_domain.findMany({
      where: { event_id: eventId },
      select: { domain_name: true },
    }),
    tx.task.findMany({
      where: { event_id: eventId },
      select: {
        id: true,
        task_skill_category: { select: { skill_CATEGORY_NAME: true } },
      },
    }),
  ]);
  const taskCategories: Record<string, string[]> = {};
  for (const t of tasks) {
    const set = new Set(
      t.task_skill_category.map((c) => c.skill_CATEGORY_NAME),
    );
    if (set.size) taskCategories[String(t.id)] = [...set].sort();
  }
  return {
    domains: [...new Set(domains.map((d) => d.domain_name))].sort(),
    taskCategories,
  };
}

/**
 * Classification utilisée pour la progression : figée si l'événement est clos (terminé ou
 * annulé), vivante sinon. Un reclassement ultérieur (catalogue, compétences) ne fait ni gagner
 * ni perdre de progression sur un événement clos.
 */
export async function classificationOf(
  tx: Tx,
  eventId: number,
): Promise<Classification> {
  const snap = await tx.badge_event_snapshot.findUnique({
    where: { event_id: eventId },
    select: { domains: true, task_categories: true },
  });
  if (!snap) return liveClassification(tx, eventId);
  return {
    domains: (snap.domains as string[]) ?? [],
    taskCategories: (snap.task_categories as Record<string, string[]>) ?? {},
  };
}

/** Fige (une seule fois, INSERT IGNORE) la classification d'un événement terminé ou annulé. */
export async function freezeIfClosed(tx: Tx, eventId: number, now: Date) {
  const event = await tx.event.findUnique({
    where: { id: eventId },
    select: { status: true },
  });
  if (!event || !CLOSED.includes(event.status)) return false;
  const exists = await tx.badge_event_snapshot.findUnique({
    where: { event_id: eventId },
    select: { event_id: true },
  });
  if (exists) return false;
  const c = await liveClassification(tx, eventId);
  const { count } = await tx.badge_event_snapshot.createMany({
    data: [
      {
        event_id: eventId,
        domains: c.domains,
        task_categories: c.taskCategories,
        frozen_at: now,
      },
    ],
    skipDuplicates: true,
  });
  return count > 0;
}
