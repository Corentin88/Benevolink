/**
 * Scénarios d'horaires et de responsabilités, par les services réels : report de créneau
 * (reconfirmations), créneau et mission annulés, inscriptions fermées, annulations
 * d'événements, co-organisation et transfert du principal (accepté / en attente).
 */
import { ChatService } from 'src/chat/chat.service';
import { PrincipalTransferService } from 'src/chat/principal-transfer.service';
import { EventService } from 'src/event/event.service';
import { ReconfirmationService } from 'src/schedule/reconfirmation.service';
import { ScheduleService } from 'src/schedule/schedule.service';
import { TaskService } from 'src/task/task.service';
import { candidates, enroll, futureSlots } from './seed-applications';
import { eventsOf } from './seed-events';
import type { SeedContext, SeedEvent, SeedSlot } from './seed-context';

export async function seedSchedule(ctx: SeedContext) {
  const schedule = ctx.get(ScheduleService);
  // Report d'un créneau occupé : reconfirmations (Louise en attente, une acceptée, une refusée)
  const fr = ctx.event('festival-report');
  const slot = futureSlots(ctx, fr)[0];
  if (slot) {
    const louise = ctx.user('louise.francois');
    await enroll(ctx, fr, slot, louise.id);
    for (const u of candidates(ctx, fr, false).slice(0, 2))
      await enroll(ctx, fr, slot, u.id);
    const { version } = await ctx.prisma.task_slot.findUniqueOrThrow({
      where: { id: slot.id },
      select: { version: true },
    });
    // Début retardé de 30 minutes, fin inchangée : reste dans l'événement
    const shift = 30 * 60_000;
    const done = await ctx.attempt('report de créneau', () =>
      schedule.rescheduleSlot(
        slot.id,
        {
          start: new Date(slot.start.getTime() + shift),
          end: slot.end,
          version,
          reason: 'Arrivée du matériel décalée d’une demi-heure.',
        },
        ctx.auth(fr.principalId),
      ),
    );
    if (done) {
      const pending = await ctx.prisma.assignment_reconfirmation.findMany({
        where: { slot_id: slot.id, status: 'pending' },
        select: { id: true, user_id: true },
      });
      const others = pending.filter((p) => p.user_id !== louise.id);
      const rec = ctx.get(ReconfirmationService);
      if (others[0])
        await ctx.attempt('reconfirmation acceptée', () =>
          rec.accept(others[0].id, ctx.auth(others[0].user_id)),
        );
      if (others[1])
        await ctx.attempt('reconfirmation refusée', () =>
          rec.refuse(
            others[1].id,
            'Plus disponible à ce nouvel horaire.',
            ctx.auth(others[1].user_id),
          ),
        );
      ctx.note(
        'Reconfirmations',
        `louise.francois : reconfirmation EN ATTENTE (« ${fr.name} », début du créneau décalé de 30 min) ; une acceptée, une refusée.`,
      );
    }
  }
  // Créneau annulé (affectations annulées, bénévoles prévenus) et mission entièrement annulée
  const upcoming = eventsOf(ctx, 'upcoming').filter((e) =>
    e.key.startsWith('avenir-'),
  );
  const cancelSlot = async (e: SeedEvent, s: SeedSlot, reason: string) => {
    const { version } = await ctx.prisma.task_slot.findUniqueOrThrow({
      where: { id: s.id },
      select: { version: true },
    });
    return ctx.attempt('annulation de créneau', () =>
      schedule.cancelSlot(s.id, { version, reason }, ctx.auth(e.principalId)),
    );
  };
  const e2 = upcoming[2];
  if (e2 && futureSlots(ctx, e2)[0]) {
    await cancelSlot(
      e2,
      futureSlots(ctx, e2)[0],
      'Moins de participants attendus.',
    );
    ctx.note('Créneaux', `Créneau annulé sur « ${e2.name} ».`);
  }
  const multi = upcoming
    .slice(6)
    .map((e) => ({
      e,
      slots: futureSlots(ctx, e).filter(
        (x, _, all) => all.filter((y) => y.taskId === x.taskId).length > 1,
      ),
    }))
    .find((x) => x.slots.length > 0);
  if (multi) {
    await cancelSlot(multi.e, multi.slots[0], 'Créneau du matin supprimé.');
    ctx.note(
      'Créneaux',
      `Créneau annulé sur « ${multi.e.name} » (la mission garde ses autres créneaux ; annuler le DERNIER créneau → 409 LAST_SLOT).`,
    );
  }
  // Inscriptions fermées
  const tasks = ctx.get(TaskService);
  for (const e of [upcoming[5], eventsOf(ctx, 'far')[1]].filter(Boolean)) {
    const s = futureSlots(ctx, e)[0];
    if (!s) continue;
    const { version } = await ctx.prisma.task_slot.findUniqueOrThrow({
      where: { id: s.id },
      select: { version: true },
    });
    if (
      await ctx.attempt('fermeture des inscriptions', () =>
        tasks.updateSlot(
          s.id,
          { status: 'closed', version },
          ctx.auth(e.principalId),
        ),
      )
    )
      ctx.note(
        'Créneaux',
        `Inscriptions fermées sur un créneau de « ${e.name} ».`,
      );
  }
}

export async function seedCancellations(ctx: SeedContext) {
  const events = ctx.get(EventService);
  for (const e of eventsOf(ctx, 'cancelled'))
    await ctx.attempt(`annulation ${e.key}`, () =>
      events.cancel(
        e.id,
        'Conditions météo défavorables annoncées.',
        ctx.auth(e.principalId),
      ),
    );
  ctx.note(
    'Événements',
    `${eventsOf(ctx, 'cancelled').length} événements annulés par le service (missions et candidatures closes, bénévoles prévenus).`,
  );
}

/** Co-organisation (7a) et transfert accepté vers un non-membre (principal délégué). */
export async function seedDelegation(ctx: SeedContext) {
  const chat = ctx.get(ChatService);
  const transfers = ctx.get(PrincipalTransferService);
  const festival = ctx.event('festival');
  const alice = ctx.user('alice.mercier');
  const fs = futureSlots(ctx, festival);
  if (fs[1] && (await enroll(ctx, festival, fs[1], alice.id)))
    if (
      await ctx.attempt('désignation co-organisatrice', () =>
        chat.designate(festival.id, alice.id, ctx.auth(festival.principalId)),
      )
    )
      ctx.note(
        'Co-organisation',
        `alice.mercier co-organisatrice de « ${festival.name} » (candidatures, présences, évaluations déléguées).`,
      );

  const concert = ctx.event('concert-delegue');
  const paul = ctx.user('paul.blanc');
  const cs = futureSlots(ctx, concert)[0];
  if (cs && (await enroll(ctx, concert, cs, paul.id))) {
    await ctx.attempt('désignation paul', () =>
      chat.designate(concert.id, paul.id, ctx.auth(concert.principalId)),
    );
    await ctx.attempt('transfert principal', () =>
      transfers.propose(concert.id, paul.id, ctx.auth(concert.principalId)),
    );
    const t = await ctx.prisma.event_principal_transfer.findFirst({
      where: { event_id: concert.id, status: 'pending' },
      select: { id: true },
    });
    if (
      t &&
      (await ctx.attempt('acceptation du transfert', () =>
        transfers.accept(t.id, ctx.auth(paul.id)),
      ))
    ) {
      concert.principalId = paul.id;
      ctx.note(
        'Co-organisation',
        `paul.blanc principal DÉLÉGUÉ de « ${concert.name} » (transfert accepté, non membre de l’association).`,
      );
    }
  }
  // Transfert en attente vers un gestionnaire
  const fr = ctx.event('festival-report');
  if (
    await ctx.attempt('transfert en attente', () =>
      transfers.propose(
        fr.id,
        ctx.user('louis.roux').id,
        ctx.auth(fr.principalId),
      ),
    )
  )
    ctx.note(
      'Co-organisation',
      `Transfert du principal EN ATTENTE : « ${fr.name} » → louis.roux (« Mes événements », transferts).`,
    );
}
