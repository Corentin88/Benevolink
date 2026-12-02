import { Injectable } from '@nestjs/common';
import { BadgeService } from 'src/badge/badge.service';
import { KarmaService } from 'src/karma/karma.service';
import { ReviewService } from 'src/review/review.service';

/**
 * Récompenses à réévaluer APRÈS la validation d'une transaction métier (lots 6a-6c) : karma
 * associatif, badges (association et participants) et, à la clôture seulement, fenêtres
 * d'évaluation. Ordre fixe ; chaque étape isole ses erreurs (`…Safely`) et les demandes restent
 * dans les files persistantes (`karma_sync`, `badge_sync`), reprises par le cycle de vie : un
 * échec ici ne remet jamais en cause l'opération déjà validée. Aucune transaction ouverte ici
 * autour des étapes : chacune garde ses propres transactions et délais (C2).
 */
@Injectable()
export class RewardSyncService {
  constructor(
    private readonly karma: KarmaService,
    private readonly badges: BadgeService,
    private readonly reviews: ReviewService,
  ) {}

  /** Clôture validée (manuelle ou automatique) : karma, badges, puis fenêtres d'évaluation. */
  async afterEventClosed(eventId: number) {
    await this.afterParticipationChange(eventId);
    // Lot 6c : fenêtres d'évaluation des participants validés
    await this.reviews.openForEventSafely(eventId);
  }

  /**
   * Pointage validé (participation, correction) : karma et badges de l'association. Les
   * fenêtres d'évaluation suivent le pointage dans sa propre transaction (`syncWindow`).
   */
  async afterParticipationChange(eventId: number) {
    // Lot 6a : récompense associative
    await this.karma.processOrganizationSyncSafely(eventId);
    // Lot 6b : badges de l'association et des participants
    await this.badges.processEventSyncSafely(eventId);
  }
}
