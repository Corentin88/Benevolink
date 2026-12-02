/**
 * Scénarios précis sur l'AVENIR, tous par les services réels : liste d'attente et propositions,
 * désistements (anticipé, tardif, examiné, justificatif), chevauchement préparé, auto-décision
 * préparée (reports, annulations et co-organisation : `seed-schedule.ts`).
 */
import { WaitlistService } from 'src/application/waitlist.service';
import { WithdrawalService } from 'src/application/withdrawal.service';
import {
  applyVia,
  candidates,
  decideVia,
  deciderFor,
  enroll,
  futureSlots,
} from './seed-applications';
import { eventsOf } from './seed-events';
import { makePdf } from './seed-files';
import type { SeedContext, SeedEvent, SeedSlot } from './seed-context';

const waitlists = (ctx: SeedContext) => ctx.get(WaitlistService);
const withdrawals = (ctx: SeedContext) => ctx.get(WithdrawalService);

async function activeAssignees(ctx: SeedContext, slot: SeedSlot) {
  return ctx.prisma.task_assign.findMany({
    where: { active_slot_id: slot.id, status: 'active' },
    select: { id: true, user_id: true },
    orderBy: { id: 'asc' },
  });
}

/** Place libérée par un désistement anticipé puis proposée à la liste d'attente. */
async function freeAndOffer(
  ctx: SeedContext,
  e: SeedEvent,
  slot: SeedSlot,
  waitlister?: number,
) {
  const holders = await activeAssignees(ctx, slot);
  const leaving = holders[holders.length - 1];
  if (!leaving) return null;
  await ctx.attempt('désistement anticipé', () =>
    withdrawals(ctx).withdrawAssignment(
      leaving.id,
      { reason: 'Imprévu familial' },
      ctx.auth(leaving.user_id),
    ),
  );
  ctx.release(leaving.user_id, slot.start);
  const team = deciderFor(ctx, e, waitlister ?? -1);
  const offer = await ctx.attempt('proposition de place', () =>
    waitlists(ctx).offerSeat(
      slot.id,
      waitlister ? { applicationId: waitlister } : {},
      ctx.auth(team),
    ),
  );
  if (!offer) return null;
  return ctx.prisma.waitlist_offer.findFirstOrThrow({
    where: { slot_id: slot.id, status: 'pending' },
    select: { id: true, application: { select: { user_id: true } } },
  });
}

export async function seedWaitlists(ctx: SeedContext) {
  // Refuge complet : Jules premier en liste d'attente → proposition EN ATTENTE pour lui
  const refuge = ctx.event('refuge-complet');
  const jules = ctx.user('jules.boyer');
  const [s0, s1] = futureSlots(ctx, refuge);
  if (s0) {
    for (const u of candidates(ctx, refuge, false).slice(0, s0.capacity))
      await enroll(ctx, refuge, s0, u.id);
    const julesApp = await applyVia(ctx, s0, jules.id, {
      waitlist: true,
      message: 'Je peux venir au pied levé.',
    });
    const other = candidates(ctx, refuge, false).find(
      (u) => ctx.isFree(u.id, s0.start, s0.end) && u.id !== jules.id,
    );
    if (other) await applyVia(ctx, s0, other.id, { waitlist: true });
    const offer = await freeAndOffer(ctx, refuge, s0, julesApp ?? undefined);
    if (offer)
      ctx.note(
        'Listes d’attente',
        `jules.boyer : proposition de place EN ATTENTE (refuge, offre ${offer.id}) — accepter / refuser depuis « Mes candidatures ».`,
      );
  }
  // Second créneau : proposition acceptée par le bénévole (affectation créée par le service)
  if (s1) {
    const pool = candidates(ctx, refuge, false).filter(
      (u) => u.id !== jules.id,
    );
    for (const u of pool.slice(2, 2 + s1.capacity))
      await enroll(ctx, refuge, s1, u.id);
    const waiting = pool
      .slice(2 + s1.capacity)
      .find((u) => ctx.isFree(u.id, s1.start, s1.end));
    if (waiting) await applyVia(ctx, s1, waiting.id, { waitlist: true });
    const offer = await freeAndOffer(ctx, refuge, s1);
    if (offer) {
      const ok = await ctx.attempt('acceptation de proposition', () =>
        waitlists(ctx).acceptOffer(
          offer.id,
          ctx.auth(offer.application.user_id),
        ),
      );
      if (ok)
        ctx.note(
          'Listes d’attente',
          `Proposition ${offer.id} acceptée (refuge, second créneau).`,
        );
    }
  }
  // Événements complets : proposition refusée (sortie de liste)
  for (const e of eventsOf(ctx, 'full')
    .filter((x) => x.key !== 'refuge-complet')
    .slice(0, 1)) {
    const slot = futureSlots(ctx, e)[0];
    const offer = slot ? await freeAndOffer(ctx, e, slot) : null;
    if (offer) {
      await ctx.attempt('refus de proposition', () =>
        waitlists(ctx).declineOffer(
          offer.id,
          ctx.auth(offer.application.user_id),
        ),
      );
      ctx.note(
        'Listes d’attente',
        `Proposition ${offer.id} refusée (${e.name}).`,
      );
    }
  }
}

export async function seedWithdrawals(ctx: SeedContext) {
  // Maraude urgente (< 48 h) : désistements tardifs, l'un examiné (pénalité retenue)
  const maraude = ctx.event('maraude-urgente');
  const slot = futureSlots(ctx, maraude)[0];
  const jade = ctx.user('jade.gauthier');
  const assignment = slot ? await enroll(ctx, maraude, slot, jade.id) : null;
  // Deux autres bénévoles confirmés : l'un se désistera aussi tardivement (examiné)
  if (slot)
    for (const u of candidates(ctx, maraude, false).slice(0, 4))
      await enroll(ctx, maraude, slot, u.id);
  if (slot && assignment) {
    await ctx.attempt('désistement tardif', () =>
      withdrawals(ctx).withdrawAssignment(
        assignment,
        { reason: 'Malade, certificat médical joint.' },
        ctx.auth(jade.id),
      ),
    );
    ctx.release(jade.id, slot.start);
    const w = await ctx.prisma.assignment_withdrawal.findUniqueOrThrow({
      where: { assignment_id: assignment },
      select: { id: true },
    });
    const pdf = makePdf('Certificat medical (document de demonstration)', [
      'Document genere par la seed de recette Benevolink.',
      'Aucune donnee reelle.',
    ]);
    await ctx.attempt('justificatif', () =>
      withdrawals(ctx).addAttachment(
        w.id,
        { originalname: 'certificat.pdf', size: pdf.length, buffer: pdf },
        ctx.auth(jade.id),
      ),
    );
    // Contenu produit par la seed : marqué sain (analyse antivirus non requise, voir rapport)
    await ctx.prisma.withdrawal_attachment.updateMany({
      where: { withdrawal_id: w.id },
      data: { scan_status: 'clean', scanned_at: ctx.now },
    });
    ctx.note(
      'Désistements',
      `jade.gauthier : désistement tardif À EXAMINER avec justificatif PDF (« ${maraude.name} »).`,
    );
  }
  if (slot) {
    const other = (
      await ctx.prisma.task_assign.findMany({
        where: { active_slot_id: slot.id, status: 'active' },
        select: { id: true, user_id: true },
      })
    )[0];
    if (other) {
      await ctx.attempt('désistement tardif 2', () =>
        withdrawals(ctx).withdrawAssignment(
          other.id,
          { reason: 'Contrainte professionnelle' },
          ctx.auth(other.user_id),
        ),
      );
      ctx.release(other.user_id, slot.start);
      const w = await ctx.prisma.assignment_withdrawal.findUnique({
        where: { assignment_id: other.id },
        select: { id: true },
      });
      if (w)
        await ctx.attempt('examen du désistement', () =>
          withdrawals(ctx).reviewWithdrawal(
            w.id,
            {
              justified: false,
              penaltyApplicable: true,
              note: 'Prévenu trop tard sans motif.',
            },
            ctx.auth(ctx.user('sarah.vincent').id),
          ),
        );
      ctx.note(
        'Désistements',
        `Désistement tardif examiné (pénalité de karma retenue) sur « ${maraude.name} ».`,
      );
    }
  }
  // Désistement anticipé (> 48 h) sur un événement à venir
  const later = eventsOf(ctx, 'upcoming').find((e) =>
    e.key.startsWith('avenir-'),
  );
  const s = later ? futureSlots(ctx, later)[0] : null;
  const holder = s ? (await activeAssignees(ctx, s))[0] : null;
  if (s && holder) {
    await ctx.attempt('désistement anticipé simple', () =>
      withdrawals(ctx).withdrawAssignment(
        holder.id,
        { reason: 'Déménagement' },
        ctx.auth(holder.user_id),
      ),
    );
    ctx.release(holder.user_id, s.start);
  }
}

/** Chevauchement et auto-décision : situations préparées, action manuelle documentée. */
export async function seedPreparedRefusals(ctx: SeedContext) {
  const nathan = ctx.user('nathan.legrand');
  const future = ctx.events.filter(
    (e) => ['upcoming', 'far'].includes(e.kind) && !e.key.startsWith('banque'),
  );
  outer: for (const a of future)
    for (const b of future) {
      if (a.id >= b.id || a.orgId === b.orgId) continue;
      for (const sa of futureSlots(ctx, a))
        for (const sb of futureSlots(ctx, b))
          if (
            sa.start < sb.end &&
            sb.start < sa.end &&
            ctx.isFree(nathan.id, sa.start, sa.end)
          ) {
            const first = await applyVia(ctx, sa, nathan.id);
            const second = first ? await applyVia(ctx, sb, nathan.id) : null;
            if (first && second) {
              await decideVia(ctx, a, sa, first, nathan.id, 'accept');
              ctx.note(
                'Refus à déclencher',
                `CHEVAUCHEMENT : accepter la candidature ${second} de nathan.legrand sur « ${b.name} » (équipe de l’événement) → 409 (mission déjà confirmée sur « ${a.name} » au même moment).`,
              );
              break outer;
            }
          }
    }
  // Eva : affectée à la maraude dont elle sera exclue (salon, 7h)
  const maraude = ctx.event('maraude-exclusion');
  const ms = futureSlots(ctx, maraude)[0];
  if (ms) await enroll(ctx, maraude, ms, ctx.user('eva.garnier').id);
  // Gestionnaire qui candidate dans sa propre association
  const manon = ctx.user('manon.garcia');
  const jardins = ctx.events.find(
    (e) =>
      e.orgId === ctx.org('jardins').id && ['upcoming', 'far'].includes(e.kind),
  );
  const js = jardins ? futureSlots(ctx, jardins)[0] : null;
  if (jardins && js) {
    const id = await applyVia(ctx, js, manon.id, {
      message: 'Je viens aussi en renfort !',
    });
    if (id)
      ctx.note(
        'Refus à déclencher',
        `AUTO-DÉCISION : connecté comme manon.garcia, décider sa propre candidature ${id} (« ${jardins.name} ») → 409 SELF_DECISION.`,
      );
  }
  // Capacité : créneau complet sans liste d'attente
  const full = eventsOf(ctx, 'full')[0];
  if (full)
    ctx.note(
      'Refus à déclencher',
      `CAPACITÉ : candidater sans liste d’attente sur « ${full.name} » (complet) → 409 SLOT_FULL, puis rejoindre la liste d’attente.`,
    );
  ctx.note(
    'Refus à déclencher',
    'E-MAIL NON VÉRIFIÉ : connecté comme ines.morel, candidater → 403 (adresse à vérifier).',
  );
}
