import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';
import { event_status } from 'prisma/generated/prisma/enums';
import { ACTIVE_PUBLISHED_STATUSES, timeBasedStatus } from './event-rules';
import { ReconfirmationService } from 'src/schedule/reconfirmation.service';
import { ApplicationService } from 'src/application/application.service';
import { KarmaService } from 'src/karma/karma.service';
import { BadgeService } from 'src/badge/badge.service';
import { ReviewService } from 'src/review/review.service';

const SYNC_INTERVAL_MS = 60_000;

/**
 * Transitions automatiques (BL-EVT-05, BL-EVT-06) : un événement publié passe `in_progress`
 * à son début et `end` à son heure de fin. Chaque transition est historisée (user_id nul).
 * Les reconfirmations sans réponse au début de leur créneau expirent (jalon 3c) : avant la
 * clôture, pour qu'aucune demande ne reste en attente sur un événement terminé.
 * Exécution au démarrage puis chaque minute, désactivée sous Jest.
 */
@Injectable()
export class EventLifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventLifecycleService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prismaService: PrismaService,
    private readonly reconfirmations: ReconfirmationService,
    private readonly applications: ApplicationService,
    private readonly karma: KarmaService,
    private readonly badges: BadgeService,
    private readonly reviews: ReviewService,
  ) {}

  onModuleInit() {
    if (process.env.JEST_WORKER_ID !== undefined) return;
    void this.runSafely();
    this.timer = setInterval(() => void this.runSafely(), SYNC_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSafely() {
    if (this.running) return;
    this.running = true;
    try {
      await this.reconfirmations.expireDue();
      // Lot 4a : propositions de place expirées, justificatifs arrivés à échéance
      await this.applications.expireOffers();
      await this.applications.purgeAttachments();
      await this.syncTimeBasedStatuses();
      // Lot 6a : demandes de réévaluation du karma associatif dues (file persistante)
      await this.karma.processPendingOrganizationSyncs();
      // Lot 6b : catalogue des badges puis demandes de réévaluation dues (file distincte)
      await this.badges.processPendingEventSyncs();
    } catch (error) {
      this.logger.error('Synchronisation des statuts impossible', error);
    }
    // Lot 6c : fenêtres d'évaluation manquantes, révélations arrivées à échéance. Isolé : un
    // échec persistant d'une étape précédente ne bloque jamais l'ouverture ni la révélation.
    try {
      await this.reviews.processDue();
    } catch (error) {
      this.logger.error('Traitement des évaluations impossible', error);
    } finally {
      this.running = false;
    }
  }

  /** Applique les transitions horaires dues ; renvoie le nombre d'événements modifiés. */
  async syncTimeBasedStatuses(now = new Date()): Promise<number> {
    const due = await this.prismaService.event.findMany({
      where: {
        status: { in: ACTIVE_PUBLISHED_STATUSES },
        OR: [
          { end: { lte: now } },
          { status: event_status.published, start: { lte: now } },
        ],
      },
      select: { id: true, status: true, start: true, end: true },
    });

    let changed = 0;
    for (const event of due) {
      const target = timeBasedStatus(event.status, event.start, event.end, now);
      if (target === event.status) continue;
      const done = await this.prismaService.$transaction(async (tx) => {
        // Garde sur le statut lu : une annulation concurrente n'est jamais écrasée
        const { count } = await tx.event.updateMany({
          where: { id: event.id, status: event.status },
          data: {
            status: target,
            ...(target === event_status.end ? { closed_at: event.end } : {}),
          },
        });
        if (count === 0) return false;
        await tx.event_status_history.create({
          data: {
            event_id: event.id,
            from_status: event.status,
            to_status: target,
            reason:
              target === event_status.end
                ? 'Clôture automatique à l’heure de fin'
                : 'Début de l’événement',
          },
        });
        // Lot 6a : karma associatif à réévaluer, demande validée avec la transition
        await this.karma.requestOrganizationSync(tx, event.id);
        return true;
      });
      if (done) changed++;
      // Lot 6a : récompense associative évaluée après la clôture validée
      if (done && target === event_status.end) {
        await this.karma.processOrganizationSyncSafely(event.id);
        await this.badges.processEventSyncSafely(event.id);
        await this.reviews.openForEventSafely(event.id);
      }
    }
    return changed;
  }
}
