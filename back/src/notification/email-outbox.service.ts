import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from 'prisma/prisma.service';
import {
  email_outbox_status,
  type notification_kind,
} from 'prisma/generated/prisma/enums';
import { MailDeliveryError, MailService } from 'src/mail/mail.service';
import { notificationMail } from 'src/mail/templates';
import { isDemoAddress } from 'src/public-demo/demo-address';
import {
  CHAT_KINDS,
  REMINDER_KINDS,
  toPreferences,
  wantsEmail,
} from './preferences';
import { chatEmailSkip } from 'src/chat/chat-outbox-check';
import {
  DISCOVERY_OUTBOX_KINDS,
  discoveryEmailSkip,
} from 'src/discovery/discovery-outbox-check';
import { reminderStillValid } from './reminder.service';
import { ACTION_KINDS, openActionIds } from './action-state';

/** Libellé du bouton et action attendue, par type de notification. */
const MAIL_ACTIONS: Record<
  notification_kind,
  { label: string; needsAction: boolean }
> = {
  application_received: {
    label: 'Examiner les candidatures',
    needsAction: true,
  },
  late_withdrawal_review: {
    label: 'Examiner le désistement',
    needsAction: true,
  },
  attendance_claim_received: {
    label: 'Examiner la demande',
    needsAction: true,
  },
  reconfirmation_answered: { label: 'Voir les réponses', needsAction: false },
  application_accepted: { label: 'Voir mes candidatures', needsAction: false },
  application_denied: { label: 'Voir mes candidatures', needsAction: false },
  waitlist_offer: { label: 'Répondre à la proposition', needsAction: true },
  reconfirmation_requested: {
    label: 'Répondre au changement',
    needsAction: true,
  },
  engagement_cancelled: { label: 'Voir mes candidatures', needsAction: false },
  event_cancelled: { label: 'Voir mes candidatures', needsAction: false },
  attendance_claim_resolved: {
    label: 'Voir mes candidatures',
    needsAction: false,
  },
  mission_reminder: { label: 'Voir ma mission', needsAction: false },
  waitlist_offer_reminder: {
    label: 'Répondre à la proposition',
    needsAction: true,
  },
  // Doublons d'e-mails directs : jamais envoyés par l'outbox (IN_APP_ONLY_KINDS)
  organization_invitation: { label: 'Voir mes invitations', needsAction: true },
  organization_invitation_answered: {
    label: 'Voir l’association',
    needsAction: false,
  },
  organization_transfer_requested: {
    label: 'Voir mes invitations',
    needsAction: true,
  },
  organization_transfer_answered: {
    label: 'Voir l’association',
    needsAction: false,
  },
  organization_status_changed: {
    label: 'Voir l’association',
    needsAction: false,
  },
  organization_verification_changed: {
    label: 'Voir l’association',
    needsAction: false,
  },
  // Lot 6b : jamais d'e-mail (IN_APP_ONLY_KINDS), entrée requise par le typage exhaustif
  badge_awarded: { label: 'Voir mes badges', needsAction: false },
  // Lot 6c : jamais d'e-mail (IN_APP_ONLY_KINDS)
  review_available: { label: 'Évaluer', needsAction: false },
  review_published: { label: 'Voir l’évaluation', needsAction: false },
  review_response_received: { label: 'Voir la réponse', needsAction: false },
  review_moderation: { label: 'Voir la décision', needsAction: false },
  // Lot 7f : chat (jamais de contenu de message dans l'e-mail, lien protégé seulement)
  chat_messages: { label: 'Ouvrir la conversation', needsAction: false },
  chat_mention: { label: 'Voir le message', needsAction: false },
  chat_reply: { label: 'Voir la réponse', needsAction: false },
  chat_announcement: { label: 'Lire l’annonce', needsAction: false },
  chat_pinned: { label: 'Voir le message épinglé', needsAction: false },
  chat_digest: { label: 'Ouvrir mes conversations', needsAction: false },
  chat_expiry_warning: { label: 'Ouvrir la conversation', needsAction: false },
  event_co_organizer_designated: {
    label: 'Voir l’événement',
    needsAction: false,
  },
  event_co_organizer_removed: { label: 'Voir l’événement', needsAction: false },
  principal_transfer_requested: {
    label: 'Répondre à la demande',
    needsAction: true,
  },
  principal_transfer_answered: {
    label: 'Voir l’événement',
    needsAction: false,
  },
  // Lots 7h-7i : modération, signalements, suspension
  chat_content_removed: { label: 'Voir la décision', needsAction: false },
  chat_warning: { label: 'Voir l’avertissement', needsAction: false },
  chat_exclusion: { label: 'Voir la décision', needsAction: false },
  chat_report_decision: { label: 'Voir la décision', needsAction: false },
  // Lot 7g : interne seule (IN_APP_ONLY_KINDS)
  attachment_rejected: { label: 'Voir', needsAction: false },
  chat_report_received: { label: 'Examiner le signalement', needsAction: true },
  account_suspension: { label: 'En savoir plus', needsAction: false },
  // Lot 8 : favoris, suivis, recherches enregistrées (informations facultatives)
  followed_organization_event: {
    label: "Voir l'événement",
    needsAction: false,
  },
  favorite_seat_available: { label: 'Voir la mission', needsAction: false },
  favorite_event_changed: { label: "Voir l'événement", needsAction: false },
  favorite_event_cancelled: { label: "Voir l'événement", needsAction: false },
  favorite_reminder: { label: "Voir l'événement", needsAction: false },
  saved_search_alert: { label: 'Voir mes recherches', needsAction: false },
};

export const OUTBOX = {
  /** Fréquence du traitement */
  intervalMs: 10_000,
  /** E-mails pris par passage (garde-fou contre un envoi de masse) */
  batchSize: 20,
  /** Réservation d'un e-mail ; au-delà, un autre traitement peut le reprendre */
  lockMs: 120_000,
  /** Tentatives au total, puis statut « failed » */
  maxAttempts: 5,
  /** Délais avant la tentative suivante (après la 1re, 2e, 3e, 4e) */
  backoffMs: [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000],
  /** Un e-mail non parti après ce délai n'est plus envoyé (statut « expired ») */
  maxAgeMs: 72 * 3_600_000,
};

/** Adresse simple sans caractère de contrôle ni séparateur d'en-tête. */
const SAFE_ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export interface OutboxRunResult {
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
  expired: number;
}

/**
 * Envoi des e-mails transactionnels en attente (lot 5b, outbox MariaDB).
 *
 * - Réservation atomique `UPDATE … ORDER BY id LIMIT n` avec un jeton propre au passage : deux
 *   traitements (deux instances, deux passages) ne prennent jamais le même e-mail en même temps.
 * - Un arrêt brutal laisse l'e-mail « sending » : il est repris à l'expiration de la réservation.
 *   Limite assumée : livraison « au moins une fois ». Si l'arrêt survient entre l'acceptation SMTP
 *   et l'enregistrement du succès, le message peut repartir ; le Message-ID stable
 *   (`outbox-<id>`) permet au serveur destinataire de le dédoublonner.
 * - Adresse lue au moment de l'envoi : compte supprimé ou adresse non vérifiée → « skipped » ;
 *   adresse changée → nouvelle adresse confirmée.
 * - Journaux et base : code d'erreur technique seulement, jamais l'adresse ni le contenu.
 * - Lot 5c : préférences et validité des rappels revérifiées juste avant l'envoi
 *   (« skipped » : PREFERENCE_OFF, OBSOLETE).
 * - Lot 5d : e-mail d'action (proposition, reconfirmation, examen) non envoyé si l'action est
 *   déjà traitée ou expirée (OBSOLETE).
 */
@Injectable()
export class EmailOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailOutboxService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    // Envoi désactivé : les e-mails restent en attente et expirent (aucun envoi de masse différé)
    if (process.env.JEST_WORKER_ID !== undefined || !this.mail.enabled) return;
    this.timer = setInterval(() => void this.tick(), OUTBOX.intervalMs);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.processDue();
    } catch {
      this.logger.warn('Traitement des e-mails en attente interrompu');
    } finally {
      this.running = false;
    }
  }

  /** Un passage : expiration, abandon des envois interrompus trop souvent, puis envoi d'un lot. */
  async processDue(now = new Date()): Promise<OutboxRunResult> {
    const result: OutboxRunResult = {
      sent: 0,
      retried: 0,
      failed: 0,
      skipped: 0,
      expired: 0,
    };
    const tooOld = new Date(now.getTime() - OUTBOX.maxAgeMs);
    result.expired = (
      await this.prisma.email_outbox.updateMany({
        where: {
          created_at: { lt: tooOld },
          OR: [
            { status: email_outbox_status.pending },
            {
              status: email_outbox_status.sending,
              locked_until: { lt: now },
            },
          ],
        },
        data: {
          status: email_outbox_status.expired,
          locked_until: null,
          claim_token: null,
        },
      })
    ).count;
    result.failed += (
      await this.prisma.email_outbox.updateMany({
        where: {
          status: email_outbox_status.sending,
          locked_until: { lt: now },
          attempts: { gte: OUTBOX.maxAttempts },
        },
        data: {
          status: email_outbox_status.failed,
          last_error: 'INTERRUPTED',
          locked_until: null,
          claim_token: null,
        },
      })
    ).count;

    const token = randomUUID();
    const lockedUntil = new Date(now.getTime() + OUTBOX.lockMs);
    await this.prisma.$executeRaw`
      UPDATE email_outbox
      SET status = 'sending', claim_token = ${token}, locked_until = ${lockedUntil},
          attempts = attempts + 1
      WHERE attempts < ${OUTBOX.maxAttempts}
        AND ((status = 'pending' AND next_attempt_at <= ${now})
          OR (status = 'sending' AND locked_until < ${now}))
      ORDER BY id
      LIMIT ${OUTBOX.batchSize}`;

    const claimed = await this.prisma.email_outbox.findMany({
      where: { claim_token: token, status: email_outbox_status.sending },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        attempts: true,
        details: true,
        notification: {
          select: {
            id: true,
            user_id: true,
            kind: true,
            resource_type: true,
            resource_id: true,
            dedupe_key: true,
            title: true,
            body: true,
            link: true,
            event: { select: { name: true } },
            user: {
              select: {
                mail: true,
                demo_key: true,
                deleted_at: true,
                email_verified_at: true,
                notification_preference: true,
                profil: { select: { first_name: true }, take: 1 },
              },
            },
          },
        },
      },
    });

    for (const row of claimed) {
      // Réservation prolongée e-mail par e-mail ; repris par un autre traitement → on s'arrête là
      const { count: stillMine } = await this.prisma.email_outbox.updateMany({
        where: { id: row.id, claim_token: token },
        data: { locked_until: new Date(Date.now() + OUTBOX.lockMs) },
      });
      if (stillMine === 0) continue;
      const { notification: n } = row;
      const skip =
        n.user.demo_key || isDemoAddress(n.user.mail)
          ? 'DEMO_RECIPIENT'
          : n.user.deleted_at
            ? 'ACCOUNT_DELETED'
            : !n.user.email_verified_at
              ? 'EMAIL_UNVERIFIED'
              : !SAFE_ADDRESS.test(n.user.mail)
                ? 'INVALID_ADDRESS'
                : // Lot 5c : préférence relue à l'envoi (désactivée entre-temps → pas d'envoi)
                  !wantsEmail(
                      n.kind,
                      toPreferences(n.user.notification_preference),
                    )
                  ? 'PREFERENCE_OFF'
                  : // Rappel obsolète (annulation, report, offre traitée, créneau commencé)
                    REMINDER_KINDS.has(n.kind) &&
                      !(await reminderStillValid(this.prisma, n, now))
                    ? 'OBSOLETE'
                    : // Lot 5d : action déjà traitée ou expirée (proposition, report, examen…)
                      ACTION_KINDS.has(n.kind) &&
                        !(await openActionIds(this.prisma, [n], now)).has(n.id)
                      ? 'OBSOLETE'
                      : // Lot 7f : droits, contenu et préférences de chat revérifiés
                        CHAT_KINDS.has(n.kind)
                        ? await chatEmailSkip(this.prisma, n, now)
                        : // Lot 8 : favoris, suivis, alertes de recherche revérifiés à l'envoi
                          DISCOVERY_OUTBOX_KINDS.has(n.kind)
                          ? await discoveryEmailSkip(this.prisma, n, now)
                          : null;
      if (skip) {
        await this.finish(row.id, token, {
          status: email_outbox_status.skipped,
          last_error: skip,
        });
        result.skipped++;
        continue;
      }
      const action = MAIL_ACTIONS[n.kind];
      const details = Array.isArray(row.details)
        ? row.details.filter((d): d is string => typeof d === 'string')
        : [];
      try {
        await this.mail.deliver(
          n.user.mail,
          notificationMail({
            firstName: n.user.profil[0]?.first_name,
            title: n.title,
            body: n.body,
            details,
            eventName: n.event?.name,
            actionLabel: action.label,
            url: this.mail.appLink(n.link),
            needsAction: action.needsAction,
          }),
          `outbox-${row.id}`,
        );
        await this.finish(row.id, token, {
          status: email_outbox_status.sent,
          sent_at: new Date(),
          last_error: null,
        });
        result.sent++;
      } catch (error) {
        const code =
          error instanceof MailDeliveryError ? error.code : 'SEND_FAILED';
        const last = row.attempts >= OUTBOX.maxAttempts;
        await this.finish(row.id, token, {
          status: last
            ? email_outbox_status.failed
            : email_outbox_status.pending,
          last_error: code.slice(0, 60),
          next_attempt_at: new Date(
            Date.now() +
              OUTBOX.backoffMs[
                Math.min(row.attempts - 1, OUTBOX.backoffMs.length - 1)
              ],
          ),
        });
        if (last) {
          result.failed++;
          this.logger.warn(
            `E-mail #${row.id} abandonné après ${row.attempts} tentatives (${code})`,
          );
        } else result.retried++;
      }
    }
    return result;
  }

  /** Clôt une réservation ; sans effet si un autre traitement a repris l'e-mail entre-temps. */
  private finish(
    id: number,
    token: string,
    data: {
      status: email_outbox_status;
      last_error?: string | null;
      sent_at?: Date;
      next_attempt_at?: Date;
    },
  ) {
    return this.prisma.email_outbox.updateMany({
      where: { id, claim_token: token },
      data: { ...data, locked_until: null, claim_token: null },
    });
  }
}
