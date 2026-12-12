import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  reconfirmation_status,
  user_apply_task_state,
  waitlist_offer_status,
} from 'prisma/generated/prisma/enums';
import { asText, parseIsoDay, zonedMidnight } from './discovery-rules';
import { buildIcs } from './ics';
import { DISCOVERABLE } from './candidate-loader.service';

const MAX_RANGE_DAYS = 120;
const ICS_PAST_DAYS = 90;

const slotSelect = {
  id: true,
  start: true,
  end: true,
  task: {
    select: {
      name: true,
      address: { select: { city: true } },
      event: {
        select: {
          id: true,
          name: true,
          timezone: true,
          address: {
            select: { city: true, street: true, num: true, postal_code: true },
          },
        },
      },
    },
  },
} as const;

/**
 * Calendrier « Mes engagements » (6.12) : entièrement DÉRIVÉ des candidatures, propositions,
 * reconfirmations, affectations et historique existants (aucune table de planning, aucune
 * saisie). Une entrée par engagement (clé stable) : une affectation n'apparaît jamais aussi comme
 * candidature. Favoris facultatifs. Privé : seul le compte connecté y accède.
 */
@Injectable()
export class EngagementCalendarService {
  constructor(private readonly prisma: PrismaService) {}

  private range(rawFrom: unknown, rawTo: unknown) {
    const f = parseIsoDay(asText(rawFrom));
    const t = parseIsoDay(asText(rawTo));
    if (!f || !t)
      throw new BadRequestException('Période invalide (AAAA-MM-JJ)');
    const from = zonedMidnight(...f);
    const next = new Date(Date.UTC(t[0], t[1] - 1, t[2] + 1));
    const to = zonedMidnight(
      next.getUTCFullYear(),
      next.getUTCMonth() + 1,
      next.getUTCDate(),
    );
    if (
      to <= from ||
      to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000
    )
      throw new BadRequestException(`Période de 1 à ${MAX_RANGE_DAYS} jours`);
    return { from, to };
  }

  async calendar(
    userId: number,
    rawFrom: unknown,
    rawTo: unknown,
    withFavorites: boolean,
  ) {
    const { from, to } = this.range(rawFrom, rawTo);
    const inRange = { start: { lt: to }, end: { gt: from } };
    const [assignments, applications, favorites] = await Promise.all([
      this.prisma.task_assign.findMany({
        where: { user_id: userId, slot: inRange },
        select: {
          id: true,
          status: true,
          slot: { select: slotSelect },
          reconfirmations: {
            where: { status: reconfirmation_status.pending },
            select: { id: true },
          },
        },
      }),
      this.prisma.user_apply_task.findMany({
        where: {
          user_id: userId,
          state: {
            in: [
              user_apply_task_state.in_progress,
              user_apply_task_state.waitlisted,
            ],
          },
          slot: inRange,
        },
        select: {
          id: true,
          state: true,
          slot: { select: slotSelect },
          offers: {
            where: {
              status: waitlist_offer_status.pending,
              expires_at: { gt: new Date() },
            },
            select: { id: true },
          },
        },
      }),
      withFavorites
        ? this.prisma.favorite_event.findMany({
            where: {
              user_id: userId,
              event: { ...DISCOVERABLE, start: { lt: to }, end: { gt: from } },
            },
            select: {
              event: {
                select: {
                  id: true,
                  name: true,
                  start: true,
                  end: true,
                  timezone: true,
                  address: { select: { city: true } },
                },
              },
            },
          })
        : [],
    ]);
    type Item = {
      key: string;
      kind: string;
      start: Date;
      end: Date;
      timezone: string;
      eventId: number;
      eventName: string;
      taskName: string | null;
      slotId: number | null;
      city: string | null;
      status: string;
    };
    const items: Item[] = [];
    const engagedEvents = new Set<number>();
    const slotItem = (
      key: string,
      kind: string,
      status: string,
      slot: (typeof assignments)[number]['slot'],
    ) => {
      if (!slot) return;
      engagedEvents.add(slot.task.event.id);
      items.push({
        key,
        kind,
        start: slot.start,
        end: slot.end,
        timezone: slot.task.event.timezone,
        eventId: slot.task.event.id,
        eventName: slot.task.event.name ?? '',
        taskName: slot.task.name,
        slotId: slot.id,
        city: slot.task.address?.city ?? slot.task.event.address?.city ?? null,
        status,
      });
    };
    for (const a of assignments) {
      const kind =
        a.reconfirmations.length ||
        a.status === assignment_status.change_pending
          ? 'reconfirmation'
          : a.status === assignment_status.completed ||
              a.status === assignment_status.no_show
            ? 'completed'
            : a.status === assignment_status.cancelled
              ? 'cancelled'
              : 'assignment';
      slotItem(`a:${a.id}`, kind, a.status, a.slot);
    }
    for (const ap of applications) {
      const kind =
        ap.state === user_apply_task_state.waitlisted
          ? ap.offers.length
            ? 'offer'
            : 'waitlist'
          : 'application';
      slotItem(`ap:${ap.id}`, kind, ap.state, ap.slot);
    }
    for (const f of favorites) {
      const e = f.event;
      if (engagedEvents.has(e.id) || !e.start || !e.end) continue;
      items.push({
        key: `f:${e.id}`,
        kind: 'favorite',
        start: e.start,
        end: e.end,
        timezone: e.timezone,
        eventId: e.id,
        eventName: e.name ?? '',
        taskName: null,
        slotId: null,
        city: e.address?.city ?? null,
        status: 'favorite',
      });
    }
    items.sort(
      (a, b) =>
        a.start.getTime() - b.start.getTime() || a.key.localeCompare(b.key),
    );
    return { items };
  }

  /** Missions confirmées (à venir et 90 derniers jours) au format iCalendar. */
  async ics(userId: number, now = new Date()) {
    const rows = await this.prisma.task_assign.findMany({
      where: {
        user_id: userId,
        status: {
          in: [
            assignment_status.active,
            assignment_status.cancellation_requested,
            assignment_status.completed,
          ],
        },
        slot: {
          end: { gt: new Date(now.getTime() - ICS_PAST_DAYS * 86_400_000) },
        },
      },
      select: { id: true, slot: { select: slotSelect } },
      orderBy: { id: 'asc' },
      take: 1000,
    });
    const front = (process.env.FRONTEND_URL ?? '').replace(/\/+$/, '');
    return buildIcs(
      rows
        .filter((r) => r.slot)
        .map((r) => {
          const s = r.slot!;
          const a = s.task.event.address;
          const location = s.task.address?.city
            ? s.task.address.city
            : [a?.num, a?.street, a?.postal_code, a?.city]
                .filter(Boolean)
                .join(' ');
          return {
            uid: `assignment-${r.id}@benevolink`,
            start: s.start,
            end: s.end,
            stamp: now,
            summary: `${s.task.name} — ${s.task.event.name ?? ''}`,
            description: 'Mission confirmée sur Bénévolink.',
            location: location || undefined,
            url: front ? `${front}/event/${s.task.event.id}` : undefined,
          };
        }),
    );
  }
}
