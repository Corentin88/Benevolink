/**
 * Candidatures et affectations.
 * - Créneaux À VENIR : services réels (`ApplicationService.apply`, `decide`) — contrôles de
 *   capacité, de doublon, de chevauchement et d'adresse vérifiée appliqués.
 * - Créneaux PASSÉS (ou déjà commencés) : lignes que les services auraient écrites à l'époque
 *   (candidature acceptée par l'équipe + affectation active), sans chevauchement.
 */
import { ApplicationService } from 'src/application/application.service';
import type { SeedContext, SeedEvent, SeedSlot } from './seed-context';

/** Comptes exclus des candidatures : non vérifié (refusé par l'API). */
const NEVER_APPLY = ['ines.morel'];
/** Comptes seulement présents dans l'historique (suspendu, futur anonymisé). */
const HISTORY_ONLY = ['kevin.girard', 'gabriel.andre'];
/** Comptes réservés à des scénarios précis sur l'avenir. */
const RESERVED = [
  'jules.boyer',
  'nathan.legrand',
  'jade.gauthier',
  'louise.francois',
  'eva.garnier',
  'alice.mercier',
  'paul.blanc',
  'manon.garcia',
];

/** Créneaux encore à venir d'un événement. */
export const futureSlots = (ctx: SeedContext, e: SeedEvent) =>
  e.slots.filter((s) => s.start.getTime() > Date.now() + ctx.hours(1));

export function teamOf(ctx: SeedContext, e: SeedEvent) {
  const org = [...ctx.orgs.values()].find((o) => o.id === e.orgId)!;
  return new Set([org.ownerId, ...org.managerIds]);
}

/** Candidats possibles pour un événement : hors équipe de l'association. */
export function candidates(ctx: SeedContext, e: SeedEvent, past: boolean) {
  const team = teamOf(ctx, e);
  const excluded = new Set([
    ...NEVER_APPLY,
    ...(past ? [] : [...HISTORY_ONLY, ...RESERVED]),
  ]);
  return [...ctx.users.values()].filter(
    (u) => !team.has(u.id) && !excluded.has(u.key) && u.verified,
  );
}

/** Décideur : principal, sinon un autre membre de l'équipe (jamais le bénévole lui-même). */
export function deciderFor(
  ctx: SeedContext,
  e: SeedEvent,
  volunteerId: number,
) {
  const team = [...teamOf(ctx, e)].filter((id) => id !== volunteerId);
  return team.includes(e.principalId) ? e.principalId : team[0];
}

// ── Passé : lignes historiques ─────────────────────────────────────────────────────────────

export async function pastAssign(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  userId: number,
) {
  const applied = new Date(slot.start.getTime() - ctx.days(ctx.rng.int(6, 25)));
  const decided = new Date(applied.getTime() + ctx.hours(ctx.rng.int(2, 40)));
  await ctx.db.user_apply_task.create({
    data: {
      task_id: slot.taskId,
      slot_id: slot.id,
      user_id: userId,
      state: 'accept',
      slot_task: [],
      created_at: applied,
      decided_at: decided,
      decided_by_id: deciderFor(ctx, e, userId),
      active_slot_id: slot.id,
    },
  });
  const a = await ctx.db.task_assign.create({
    data: {
      task_id: slot.taskId,
      slot_id: slot.id,
      user_id: userId,
      status: 'active',
      active_slot_id: slot.id,
      slot_task: [],
      created_at: decided,
    },
    select: { id: true },
  });
  ctx.markBusy(userId, slot.start, slot.end);
  return a.id;
}

/** Candidature passée refusée ou retirée (historique). */
async function pastClosedApplication(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  userId: number,
  state: 'denied' | 'withdrawn',
) {
  const applied = new Date(slot.start.getTime() - ctx.days(ctx.rng.int(8, 20)));
  const closed = new Date(applied.getTime() + ctx.days(2));
  await ctx.db.user_apply_task.create({
    data: {
      task_id: slot.taskId,
      slot_id: slot.id,
      user_id: userId,
      state,
      slot_task: [],
      created_at: applied,
      message:
        state === 'denied' ? 'Je suis disponible toute la journée.' : null,
      ...(state === 'denied'
        ? {
            decided_at: closed,
            decided_by_id: deciderFor(ctx, e, userId),
            decision_note: 'Équipe déjà complète sur ce créneau, merci !',
          }
        : { withdrawn_at: closed }),
    },
  });
}

/** Remplit les créneaux passés / déjà commencés. Zoé (bénévole très active) en priorité. */
export async function seedPastAssignments(
  ctx: SeedContext,
  events: SeedEvent[],
) {
  const zoe = ctx.user('zoe.guerin');
  const regulars = [
    'gabriel.andre',
    'kevin.girard',
    'arthur.chevalier',
    'claire.robert',
    'lea.lefebvre',
    'chloe.bertrand',
  ];
  let count = 0;
  for (const e of events)
    await ctx.batch(async () => {
      const pool = candidates(ctx, e, true);
      for (const slot of e.slots.filter(
        (s) => s.start.getTime() <= ctx.now.getTime(),
      )) {
        const target = Math.min(slot.capacity, ctx.rng.int(1, 5));
        const ordered = [
          ...pool.filter((u) => u.id === zoe.id),
          ...pool.filter((u) => regulars.includes(u.key)),
          ...ctx.rng.shuffle(
            pool.filter((u) => u.id !== zoe.id && !regulars.includes(u.key)),
          ),
        ];
        let filled = 0;
        for (const u of ordered) {
          if (filled >= target) break;
          if (!ctx.isFree(u.id, slot.start, slot.end)) continue;
          // Une seule mission par événement et bénévole (sauf Zoé) : historique varié
          if (u.id !== zoe.id && filled > 0 && ctx.rng.chance(0.3)) continue;
          await pastAssign(ctx, e, slot, u.id);
          filled++;
          count++;
        }
        if (ctx.rng.chance(0.25)) {
          const other = ordered.find((u) =>
            ctx.isFree(u.id, slot.start, slot.end),
          );
          if (other)
            await pastClosedApplication(
              ctx,
              e,
              slot,
              other.id,
              ctx.rng.chance(0.5) ? 'denied' : 'withdrawn',
            );
        }
      }
    });
  ctx.note(
    'Candidatures',
    `${count} affectations historiques (créneaux passés ou commencés), sans chevauchement.`,
  );
}

// ── Avenir : services réels ────────────────────────────────────────────────────────────────

export async function applyVia(
  ctx: SeedContext,
  slot: SeedSlot,
  userId: number,
  opts: { waitlist?: boolean; message?: string } = {},
) {
  const done = await ctx.attempt(`candidature ${userId}/${slot.id}`, () =>
    ctx
      .get(ApplicationService)
      .apply(
        slot.id,
        { waitlist: opts.waitlist, message: opts.message },
        ctx.auth(userId),
      ),
  );
  if (!done) return null;
  const app = await ctx.prisma.user_apply_task.findFirstOrThrow({
    where: { user_id: userId, slot_id: slot.id, active_slot_id: slot.id },
    select: { id: true },
  });
  return app.id;
}

export async function decideVia(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  appId: number,
  userId: number,
  decision: 'accept' | 'deny',
  note?: string,
) {
  const ok = await ctx.attempt(`décision ${appId}`, () =>
    ctx
      .get(ApplicationService)
      .decide(appId, { decision, note }, ctx.auth(deciderFor(ctx, e, userId))),
  );
  if (ok && decision === 'accept') ctx.markBusy(userId, slot.start, slot.end);
  return !!ok;
}

/** Candidature + acceptation (si le bénévole est libre). */
export async function enroll(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  userId: number,
) {
  if (!ctx.isFree(userId, slot.start, slot.end)) return null;
  const appId = await applyVia(ctx, slot, userId, {
    message: 'Disponible, avec plaisir !',
  });
  if (!appId) return null;
  if (!(await decideVia(ctx, e, slot, appId, userId, 'accept'))) return null;
  const a = await ctx.prisma.task_assign.findFirstOrThrow({
    where: { user_id: userId, active_slot_id: slot.id },
    select: { id: true },
  });
  return a.id;
}

const MESSAGES = [
  'Bonjour, je serai ravi d’aider !',
  'J’ai déjà participé l’an dernier.',
  'Je peux venir avec mon propre matériel.',
  undefined,
  undefined,
];

/** Remplissage générique des créneaux à venir : en attente, acceptées, refusées. */
export async function seedFutureApplications(
  ctx: SeedContext,
  events: SeedEvent[],
) {
  let applied = 0;
  for (const e of events) {
    const pool = candidates(ctx, e, false);
    for (const slot of futureSlots(ctx, e)) {
      const full = e.kind === 'full';
      const n = full
        ? slot.capacity + 2
        : e.kind === 'far'
          ? ctx.rng.int(0, 2)
          : ctx.rng.int(1, Math.min(slot.capacity + 1, 5));
      let accepted = 0;
      let count = 0;
      for (const u of ctx.rng.sample(pool, n + 6)) {
        if (count >= n) break;
        if (!ctx.isFree(u.id, slot.start, slot.end)) continue;
        // Hors événements complets : une place laissée libre (« dernières places », scénarios)
        const hasSeat = accepted < slot.capacity - (full ? 0 : 1);
        const appId = await applyVia(ctx, slot, u.id, {
          waitlist: !hasSeat,
          message: ctx.rng.pick(MESSAGES),
        });
        if (!appId) continue;
        count++;
        applied++;
        if (!hasSeat) continue;
        const roll = ctx.rng.next();
        if (full || roll < 0.6) {
          if (await decideVia(ctx, e, slot, appId, u.id, 'accept')) accepted++;
        } else if (roll < 0.72)
          await decideVia(
            ctx,
            e,
            slot,
            appId,
            u.id,
            'deny',
            'Profil ne correspondant pas à la mission cette fois-ci.',
          );
      }
    }
  }
  ctx.note(
    'Candidatures',
    `${applied} candidatures déposées par le service sur les créneaux à venir.`,
  );
}
