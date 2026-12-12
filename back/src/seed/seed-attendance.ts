/**
 * Présences des créneaux passés : pointages initiaux écrits comme `AttendanceService.record` à
 * l'époque (registre, statut d'affectation, faits de karma `karmaPlan`), puis réconciliateurs
 * réels ; corrections et demandes des bénévoles par le service.
 * Remplacement de dernière minute et proposition expirée : lignes historiques du lot 4a.
 */
import { AttendanceService } from 'src/attendance/attendance.service';
import { offerExpiry } from 'src/application/application-rules';
import { karmaPlan } from 'src/attendance/attendance-rules';
import { deciderFor, pastAssign } from './seed-applications';
import type { SeedContext, SeedEvent, SeedSlot } from './seed-context';

interface Recorded {
  recordId: number;
  assignmentId: number;
  userId: number;
  event: SeedEvent;
  slot: SeedSlot;
  outcome: 'present' | 'partial' | 'absent';
}

const minutes = (s: SeedSlot) =>
  Math.round((s.end.getTime() - s.start.getTime()) / 60_000);

/** Jules : place acceptée à moins de 48 h (proposition d'une place de la liste d'attente). */
async function lateReplacement(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  userId: number,
) {
  const offeredAt = new Date(slot.start.getTime() - ctx.hours(30));
  const respondedAt = new Date(slot.start.getTime() - ctx.hours(28));
  const app = await ctx.db.user_apply_task.create({
    data: {
      task_id: slot.taskId,
      slot_id: slot.id,
      user_id: userId,
      state: 'accept',
      slot_task: [],
      created_at: new Date(slot.start.getTime() - ctx.days(5)),
      waitlisted_at: new Date(slot.start.getTime() - ctx.days(5)),
      decided_at: respondedAt,
      active_slot_id: slot.id,
    },
    select: { id: true },
  });
  const offer = await ctx.db.waitlist_offer.create({
    data: {
      application_id: app.id,
      slot_id: slot.id,
      status: 'accepted',
      offered_by_id: deciderFor(ctx, e, userId),
      offered_at: offeredAt,
      expires_at: offerExpiry(slot.start, offeredAt),
      responded_at: respondedAt,
    },
    select: { id: true },
  });
  const a = await ctx.db.task_assign.create({
    data: {
      task_id: slot.taskId,
      slot_id: slot.id,
      user_id: userId,
      status: 'active',
      active_slot_id: slot.id,
      slot_task: [],
      created_at: respondedAt,
    },
    select: { id: true },
  });
  await ctx.db.karma_event.create({
    data: {
      user_id: userId,
      kind: 'late_replacement',
      slot_id: slot.id,
      assignment_id: a.id,
      offer_id: offer.id,
      created_at: respondedAt,
      note: 'Place acceptée à 48 h ou moins du début ; bonus après participation confirmée',
    },
  });
  ctx.markBusy(userId, slot.start, slot.end);
}

/** Proposition expirée sans réponse (historique) : le bénévole reste en liste d'attente. */
async function expiredOffer(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  userId: number,
) {
  const waitlisted = new Date(slot.start.getTime() - ctx.days(6));
  const offeredAt = new Date(slot.start.getTime() - ctx.days(3));
  const app = await ctx.db.user_apply_task.create({
    data: {
      task_id: slot.taskId,
      slot_id: slot.id,
      user_id: userId,
      state: 'waitlisted',
      slot_task: [],
      created_at: waitlisted,
      waitlisted_at: waitlisted,
      active_slot_id: slot.id,
    },
    select: { id: true },
  });
  await ctx.db.waitlist_offer.create({
    data: {
      application_id: app.id,
      slot_id: slot.id,
      status: 'expired',
      offered_by_id: deciderFor(ctx, e, userId),
      offered_at: offeredAt,
      expires_at: offerExpiry(slot.start, offeredAt),
    },
  });
}

export async function seedLastMinute(ctx: SeedContext) {
  const jules = ctx.user('jules.boyer');
  const past = ctx.events.filter(
    (e) =>
      e.kind === 'past' && e.end.getTime() < ctx.now.getTime() - ctx.days(3),
  );
  let done = 0;
  for (const e of past) {
    if (done >= 2) break;
    const slot = e.slots.find((s) => ctx.isFree(jules.id, s.start, s.end));
    if (!slot) continue;
    await lateReplacement(ctx, e, slot, jules.id);
    done++;
    ctx.note(
      'Karma et badges',
      `jules.boyer : remplacement de dernière minute sur « ${e.name} » (bonus +5 avec la participation).`,
    );
  }
  const other = past.find((e) => e.key.startsWith('passe-'));
  const waiter = [...ctx.users.values()].find((u) => u.key === 'lina.robin');
  if (other && waiter && other.slots[0])
    await expiredOffer(ctx, other, other.slots[0], waiter.id);
}

function chooseOutcome(
  ctx: SeedContext,
  userKey: string,
  slot: SeedSlot,
  forceAbsent: boolean,
) {
  if (forceAbsent)
    return {
      outcome: 'absent' as const,
      absenceStatus: 'unjustified' as const,
    };
  if (userKey === 'zoe.guerin') return { outcome: 'present' as const };
  const r = ctx.rng.next();
  if (r < 0.8) return { outcome: 'present' as const };
  if (r < 0.88 && minutes(slot) > 60)
    return { outcome: 'partial' as const, minutesWorked: minutes(slot) - 45 };
  const s = ctx.rng.next();
  return {
    outcome: 'absent' as const,
    absenceStatus:
      s < 0.5
        ? ('unjustified' as const)
        : s < 0.8
          ? ('justified' as const)
          : ('pending' as const),
  };
}

/** Lignes écrites par `AttendanceService.record` (pointage initial) et `syncKarma` (karmaPlan). */
async function writeRecord(
  ctx: SeedContext,
  a: { id: number; user_id: number; slot_id: number; lateId: number | null },
  choice: ReturnType<typeof chooseOutcome>,
  recorderId: number,
  at: Date,
) {
  const note =
    choice.outcome === 'absent'
      ? 'Absent sans prévenir l’équipe.'
      : choice.outcome === 'partial'
        ? 'Parti plus tôt, prévenu.'
        : null;
  const absence = choice.outcome === 'absent' ? choice.absenceStatus : null;
  const record = await ctx.db.attendance_record.create({
    data: {
      assignment_id: a.id,
      outcome: choice.outcome,
      absence_status: absence,
      minutes_worked:
        choice.outcome === 'partial' ? choice.minutesWorked : null,
      note,
      recorded_by_id: recorderId,
      recorded_at: at,
      active_assignment_id: a.id,
    },
    select: { id: true },
  });
  await ctx.db.task_assign.update({
    where: { id: a.id },
    data: { status: choice.outcome === 'absent' ? 'no_show' : 'completed' },
  });
  const plan = karmaPlan(choice.outcome, absence, null);
  const decided = (status: string) =>
    status === 'pending'
      ? { decided_by_id: null, decided_at: null }
      : { decided_by_id: recorderId, decided_at: at };
  const base = {
    user_id: a.user_id,
    slot_id: a.slot_id,
    assignment_id: a.id,
    attendance_id: record.id,
    created_at: at,
  };
  if (plan.participation)
    await ctx.db.karma_event.create({
      data: {
        ...base,
        kind: 'participation',
        status: plan.participation,
        note: 'Participation confirmée par l’équipe',
        ...decided(plan.participation),
      },
    });
  if (plan.no_show)
    await ctx.db.karma_event.create({
      data: {
        ...base,
        kind: 'no_show',
        status: plan.no_show,
        note: 'Absence déclarée par l’équipe',
        ...decided(plan.no_show),
      },
    });
  if (a.lateId)
    await ctx.db.karma_event.update({
      where: { id: a.lateId },
      data: {
        status: plan.late_replacement,
        attendance_id: record.id,
        decided_by_id: recorderId,
        decided_at: at,
        note:
          plan.late_replacement === 'confirmed'
            ? 'Bonus retenu : participation confirmée par l’équipe'
            : 'Bonus écarté : participation non confirmée',
      },
    });
  return record.id;
}

/**
 * Pointages initiaux des créneaux passés, datés quelques heures après la fin du créneau (faits
 * de l'époque). Karma, badges et fenêtres d'évaluation sont ensuite produits par les
 * réconciliateurs réels (clôture par le cycle de vie, `KarmaService.reconcileAll`).
 */
export async function seedAttendance(ctx: SeedContext) {
  const byId = new Map([...ctx.users.values()].map((u) => [u.id, u]));
  const recorded: Recorded[] = [];
  let arthurDone = false;
  let skipped = 0;
  // Les deux événements passés les plus récents gardent une participation « à confirmer »
  const recent = ctx.events
    .filter((x) => x.kind === 'past' && x.key.startsWith('passe-'))
    .slice(0, 2)
    .map((x) => x.id);
  const pending = new Set<number>();
  for (const e of ctx.events.filter((x) => x.kind === 'past'))
    await ctx.batch(async () => {
      for (const slot of e.slots) {
        if (slot.end.getTime() > ctx.now.getTime()) continue;
        const rows = await ctx.db.task_assign.findMany({
          where: { slot_id: slot.id, status: 'active' },
          select: {
            id: true,
            user_id: true,
            karma_events: {
              where: { kind: 'late_replacement' },
              select: { id: true },
            },
          },
        });
        for (const a of rows) {
          const user = byId.get(a.user_id)!;
          // Quelques participations récentes laissées sans pointage (« à confirmer »)
          if (
            recent.includes(e.id) &&
            !pending.has(e.id) &&
            user.key !== 'zoe.guerin'
          ) {
            pending.add(e.id);
            skipped++;
            continue;
          }
          const force =
            user.key === 'arthur.chevalier' &&
            !arthurDone &&
            e.end.getTime() > ctx.now.getTime() - ctx.days(25);
          if (force) arthurDone = true;
          const lateId = a.karma_events[0]?.id ?? null;
          const choice = lateId
            ? { outcome: 'present' as const }
            : chooseOutcome(ctx, user.key, slot, force);
          const at = new Date(
            Math.min(
              slot.end.getTime() + ctx.hours(ctx.rng.int(1, 20)),
              ctx.now.getTime() - ctx.hours(1),
            ),
          );
          const recordId = await writeRecord(
            ctx,
            { id: a.id, user_id: a.user_id, slot_id: slot.id, lateId },
            choice,
            deciderFor(ctx, e, a.user_id),
            at,
          );
          recorded.push({
            recordId,
            assignmentId: a.id,
            userId: a.user_id,
            event: e,
            slot,
            outcome: choice.outcome,
          });
        }
      }
    });
  ctx.note(
    'Présences',
    `${recorded.length} pointages historiques (présents, départs anticipés, absences justifiées / injustifiées / à examiner), ${skipped} participations récentes laissées « à confirmer ».`,
  );
  return recorded;
}

/** Corrections APRÈS clôture, par le service réel (nouveau pointage, motif, karma / badges réalignés). */
export async function seedCorrections(ctx: SeedContext, recorded: Recorded[]) {
  const service = ctx.get(AttendanceService);
  const arthur = ctx.user('arthur.chevalier').id;
  const targets = recorded
    .filter((r) => r.outcome === 'absent' && r.userId !== arthur)
    .slice(0, 3);
  for (const r of targets) {
    const res = await ctx.attempt(`correction ${r.assignmentId}`, () =>
      service.record(
        r.assignmentId,
        {
          outcome: 'present',
          expectedRecordId: r.recordId,
          correctionReason: 'Présence confirmée par le responsable de poste.',
        },
        ctx.auth(deciderFor(ctx, r.event, r.userId)),
      ),
    );
    if (res) {
      r.recordId = res.id;
      r.outcome = 'present';
    }
  }
  ctx.note(
    'Présences',
    `${targets.length} pointages corrigés (absence → présence, motif) par le service après la clôture.`,
  );
}

/** Demandes des bénévoles sur un pointage : une ouverte (Arthur), une acceptée. */
export async function seedClaims(ctx: SeedContext, recorded: Recorded[]) {
  const service = ctx.get(AttendanceService);
  const arthur = recorded.find(
    (r) =>
      r.userId === ctx.user('arthur.chevalier').id && r.outcome === 'absent',
  );
  if (arthur) {
    await ctx.attempt('contestation Arthur', () =>
      service.createClaim(
        arthur.assignmentId,
        {
          kind: 'correction',
          message:
            'J’étais présent au poste de ravitaillement, voir avec le responsable.',
        },
        ctx.auth(arthur.userId),
      ),
    );
    ctx.note(
      'Présences',
      `arthur.chevalier : absence injustifiée (pénalité −15) et contestation OUVERTE sur « ${arthur.event.name} » (à traiter par l’équipe).`,
    );
  }
  const other = recorded.find(
    (r) => r.outcome === 'absent' && r.userId !== arthur?.userId,
  );
  if (other) {
    const claim = await ctx.attempt('justification', () =>
      service.createClaim(
        other.assignmentId,
        {
          kind: 'justification',
          message: 'Enfant malade le matin même, désolé.',
        },
        ctx.auth(other.userId),
      ),
    );
    if (claim)
      await ctx.attempt('traitement de la justification', () =>
        service.resolveClaim(
          claim.id,
          { accepted: true, note: 'Merci de nous avoir prévenus.' },
          ctx.auth(deciderFor(ctx, other.event, other.userId)),
        ),
      );
  }
}

/** Créneaux d'une journée en cours déjà commencés : affectés « avant » le jour J (historique). */
export async function seedTodayStarted(ctx: SeedContext, events: SeedEvent[]) {
  for (const e of events)
    for (const slot of e.slots.filter(
      (s) => s.start.getTime() <= ctx.now.getTime(),
    ))
      for (const u of ctx.rng.sample(
        [...ctx.users.values()].filter(
          (x) =>
            x.verified &&
            !['kevin.girard', 'gabriel.andre', 'ines.morel'].includes(x.key),
        ),
        6,
      )) {
        if (
          (await ctx.db.task_assign.count({
            where: { active_slot_id: slot.id },
          })) >= slot.capacity
        )
          break;
        const org = [...ctx.orgs.values()].find((o) => o.id === e.orgId)!;
        if (
          u.id === org.ownerId ||
          org.managerIds.includes(u.id) ||
          !ctx.isFree(u.id, slot.start, slot.end)
        )
          continue;
        await pastAssign(ctx, e, slot, u.id);
      }
}
