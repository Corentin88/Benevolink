import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import {
  assignment_status,
  task_slot_status,
  user_apply_task_state,
} from 'prisma/generated/prisma/enums';
import { notify } from 'src/notification/notify';
import { CandidateLoader, DISCOVERABLE } from './candidate-loader.service';
import { MeService } from './me.service';
import { SavedSearchService } from './saved-search.service';

const TICK_MS = 2 * 60_000;
const PURGE_EVERY_MS = 3_600_000;
const REMINDER_LEAD_MS = 48 * 3_600_000;
const REMINDER_MIN_MS = 24 * 3_600_000;

/**
 * Traitements périodiques du lot 8 (toutes les 2 min, une instance) : alertes des recherches
 * enregistrées, places libérées sur les missions favorites, rappels de favoris (désactivés par
 * défaut), purge de l'historique de recherche (90 jours). Idempotents : clés de déduplication
 * des notifications et état persistant (`saved_search_hit`, `favorite_slot.was_full`).
 */
@Injectable()
export class DiscoveryJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DiscoveryJobsService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastPurge = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: CandidateLoader,
    private readonly searches: SavedSearchService,
    private readonly me: MeService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    const now = new Date();
    for (const [name, job] of [
      ['alertes', () => this.searches.processDue(now)],
      ['places', () => this.favoriteSeats(now)],
      ['rappels', () => this.favoriteReminders(now)],
    ] as const) {
      try {
        await job();
      } catch {
        this.logger.warn(`Traitement « ${name} » interrompu`);
      }
    }
    if (now.getTime() - this.lastPurge >= PURGE_EVERY_MS) {
      this.lastPurge = now.getTime();
      await this.me.purgeHistory(now).catch(() => undefined);
    }
    this.running = false;
  }

  /**
   * Place libérée sur une mission favorite (6.8) : créneau observé complet au passage précédent,
   * libre maintenant. Une notification par changement d'état ; les comptes déjà candidats ou
   * affectés à ce créneau ne sont pas prévenus.
   */
  async favoriteSeats(now = new Date()) {
    const rows = await this.prisma.favorite_slot.findMany({
      where: {
        slot: {
          status: task_slot_status.open,
          start: { gt: now },
          task: { event: { ...DISCOVERABLE, demo_key: null } },
        },
      },
      select: {
        user_id: true,
        slot_id: true,
        was_full: true,
        slot: {
          select: {
            capacity: true,
            task: {
              select: {
                name: true,
                event: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      take: 5000,
    });
    if (!rows.length) return 0;
    const slotIds = [...new Set(rows.map((r) => r.slot_id))];
    const seats = await this.loader.seats(slotIds);
    const engaged = new Set(
      (
        await this.prisma.user_apply_task.findMany({
          where: {
            slot_id: { in: slotIds },
            state: {
              in: [
                user_apply_task_state.in_progress,
                user_apply_task_state.waitlisted,
                user_apply_task_state.accept,
              ],
            },
          },
          select: { user_id: true, slot_id: true },
        })
      )
        .map((r) => `${r.user_id}:${r.slot_id}`)
        .concat(
          (
            await this.prisma.task_assign.findMany({
              where: {
                slot_id: { in: slotIds },
                status: { not: assignment_status.cancelled },
              },
              select: { user_id: true, slot_id: true },
            })
          ).map((r) => `${r.user_id}:${r.slot_id}`),
        ),
    );
    let sent = 0;
    const stamp = Math.floor(now.getTime() / 60_000);
    for (const r of rows) {
      const free =
        r.slot.capacity -
        (seats.held.get(r.slot_id) ?? 0) -
        (seats.offered.get(r.slot_id) ?? 0);
      const full = free <= 0;
      if (full === r.was_full) continue;
      await this.prisma.$transaction(async (tx) => {
        // Changement d'état appliqué une seule fois (passage concurrent : 0 ligne modifiée)
        const { count } = await tx.favorite_slot.updateMany({
          where: {
            user_id: r.user_id,
            slot_id: r.slot_id,
            was_full: r.was_full,
          },
          data: { was_full: full, checked_at: now },
        });
        if (!count || full || engaged.has(`${r.user_id}:${r.slot_id}`)) return;
        sent += await notify(tx, [
          {
            userId: r.user_id,
            kind: 'favorite_seat_available',
            title: 'Une place s’est libérée sur une mission favorite',
            body: `« ${r.slot.task.name} » — ${r.slot.task.event.name ?? ''}.`,
            link: `/event/${r.slot.task.event.id}`,
            resourceType: 'task_slot',
            resourceId: r.slot_id,
            eventId: r.slot.task.event.id,
            dedupeKey: `favorite-seat:${r.slot_id}:${stamp}`,
          },
        ]);
      });
    }
    return sent;
  }

  /** Rappel d'un événement favori 24 à 48 h avant son début (désactivé par défaut). */
  async favoriteReminders(now = new Date()) {
    const rows = await this.prisma.favorite_event.findMany({
      where: {
        event: {
          ...DISCOVERABLE,
          demo_key: null,
          start: {
            gt: new Date(now.getTime() + REMINDER_MIN_MS),
            lte: new Date(now.getTime() + REMINDER_LEAD_MS),
          },
        },
      },
      select: {
        user_id: true,
        event: { select: { id: true, name: true, start: true } },
      },
      take: 2000,
    });
    if (!rows.length) return 0;
    const prefs = new Set(
      (
        await this.prisma.notification_preference.findMany({
          where: {
            user_id: { in: [...new Set(rows.map((r) => r.user_id))] },
            favorite_reminder: true,
          },
          select: { user_id: true },
        })
      ).map((p) => p.user_id),
    );
    const wanted = rows.filter((r) => prefs.has(r.user_id));
    if (!wanted.length) return 0;
    return this.prisma.$transaction((tx) =>
      notify(
        tx,
        wanted.map((r) => ({
          userId: r.user_id,
          kind: 'favorite_reminder' as const,
          title: `Bientôt : ${r.event.name ?? 'événement favori'}`,
          body: 'Un événement de vos favoris commence dans moins de 48 h.',
          link: `/event/${r.event.id}`,
          resourceType: 'event',
          resourceId: r.event.id,
          eventId: r.event.id,
          dedupeKey: `favorite-reminder:${r.event.id}:${r.event.start?.getTime() ?? 0}`,
        })),
      ),
    );
  }
}
