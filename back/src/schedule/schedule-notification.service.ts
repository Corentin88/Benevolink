import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { MailService } from 'src/mail/mail.service';
import {
  engagementCancelledMail,
  formatPeriod,
  scheduleChangeRequestMail,
} from 'src/mail/templates';

/** Page du bénévole listant ses changements d'horaires. */
export const RECONFIRMATIONS_PATH = '/mes-reconfirmations';

/** Engagement annulé à notifier (lu en base après la transaction). */
export interface CancelledEngagement {
  userId: number;
  slotId: number;
}

/**
 * E-mails des reports et annulations (BL-EVT-03, BL-EVT-04). Appelés APRÈS la transaction et
 * jamais attendus : un échec d'envoi est journalisé sans donnée personnelle et n'annule rien.
 */
@Injectable()
export class ScheduleNotificationService {
  private readonly logger = new Logger(ScheduleNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async reconfirmationsRequested(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      const rows = await this.prisma.assignment_reconfirmation.findMany({
        where: { id: { in: ids } },
        select: {
          previous_start: true,
          previous_end: true,
          proposed_start: true,
          proposed_end: true,
          user: {
            select: {
              mail: true,
              deleted_at: true,
              profil: { select: { first_name: true }, take: 1 },
            },
          },
          slot: {
            select: {
              task: {
                select: {
                  name: true,
                  event: { select: { name: true, timezone: true } },
                },
              },
            },
          },
          change: { select: { reason: true } },
        },
      });
      for (const row of rows) {
        if (row.user.deleted_at) continue;
        const { task } = row.slot;
        const tz = task.event.timezone;
        await this.mail.send(
          row.user.mail,
          scheduleChangeRequestMail({
            firstName: row.user.profil[0]?.first_name,
            eventName: task.event.name ?? 'Événement',
            taskName: task.name,
            previous: formatPeriod(row.previous_start, row.previous_end, tz),
            proposed: formatPeriod(row.proposed_start, row.proposed_end, tz),
            reason: row.change.reason ?? '—',
            url: this.mail.appLink(RECONFIRMATIONS_PATH),
          }),
        );
      }
    } catch {
      this.logger.warn('Notification « schedule_change_request » non envoyée');
    }
  }

  async engagementsCancelled(
    items: CancelledEngagement[],
    reason: string,
    scope: 'slot' | 'event',
  ): Promise<void> {
    if (items.length === 0) return;
    try {
      const slots = await this.prisma.task_slot.findMany({
        where: { id: { in: [...new Set(items.map((i) => i.slotId))] } },
        select: {
          id: true,
          start: true,
          end: true,
          task: {
            select: {
              name: true,
              event: { select: { name: true, timezone: true } },
            },
          },
        },
      });
      const users = await this.prisma.user.findMany({
        where: {
          id: { in: [...new Set(items.map((i) => i.userId))] },
          deleted_at: null,
        },
        select: {
          id: true,
          mail: true,
          profil: { select: { first_name: true }, take: 1 },
        },
      });
      const slotById = new Map(slots.map((s) => [s.id, s]));
      const userById = new Map(users.map((u) => [u.id, u]));
      for (const item of items) {
        const slot = slotById.get(item.slotId);
        const user = userById.get(item.userId);
        if (!slot || !user) continue;
        await this.mail.send(
          user.mail,
          engagementCancelledMail({
            firstName: user.profil[0]?.first_name,
            eventName: slot.task.event.name ?? 'Événement',
            taskName: slot.task.name,
            period: formatPeriod(
              slot.start,
              slot.end,
              slot.task.event.timezone,
            ),
            reason,
            scope,
          }),
        );
      }
    } catch {
      this.logger.warn('Notification « engagement_cancelled » non envoyée');
    }
  }
}
