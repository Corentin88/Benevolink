import type { Prisma } from 'prisma/generated/prisma/client';
import type { notification_kind } from 'prisma/generated/prisma/enums';

type Db = Pick<Prisma.TransactionClient, 'notification_preference'>;

/**
 * Préférences de notification (lot 5c). Trois familles :
 * - alertes de sécurité et de compte (vérification d'adresse, récupération, mot de passe) :
 *   envoyées directement par MailService, hors notifications, jamais désactivables ;
 * - changements touchant directement un engagement ou demandant une action (candidature
 *   acceptée, proposition de place, report, annulation, examen d'un désistement…) : toujours
 *   envoyés, en interne et par e-mail (adresse vérifiée) ;
 * - facultatifs : rappels (mission, proposition) et informations non indispensables.
 */
export interface NotificationPreferences {
  missionReminderEmail: boolean;
  offerReminderEmail: boolean;
  infoEmail: boolean;
  infoInApp: boolean;
  /** Lot 8 (6.8) : notifications internes facultatives des favoris et suivis */
  followedPublication: boolean;
  favoriteSeat: boolean;
  favoriteChange: boolean;
  favoriteReminder: boolean;
  /** Lot 8 : e-mails des favoris et suivis (désactivés par défaut) */
  discoveryEmail: boolean;
}

export const DEFAULT_PREFERENCES: Readonly<NotificationPreferences> = {
  missionReminderEmail: true,
  offerReminderEmail: true,
  infoEmail: true,
  infoInApp: true,
  followedPublication: true,
  favoriteSeat: true,
  favoriteChange: true,
  favoriteReminder: false,
  discoveryEmail: false,
};

/** Informations non indispensables : notification interne et e-mail désactivables. */
export const INFO_KINDS: ReadonlySet<notification_kind> = new Set([
  'application_received',
  'reconfirmation_answered',
  'organization_verification_changed',
  // Lot 6b : badge obtenu, information facultative
  'badge_awarded',
  // Lot 6c : évaluations (disponible, publiée, réponse), informations facultatives
  'review_available',
  'review_published',
  'review_response_received',
] as notification_kind[]);

/**
 * Notifications internes doublant un e-mail direct déjà envoyé par le service des associations
 * (invitation, transfert, suspension) : jamais d'e-mail supplémentaire par l'outbox.
 */
export const IN_APP_ONLY_KINDS: ReadonlySet<notification_kind> = new Set([
  'organization_invitation',
  'organization_invitation_answered',
  'organization_transfer_requested',
  'organization_transfer_answered',
  'organization_status_changed',
  // Lot 6b : badge obtenu, notification interne seule (aucun e-mail systématique)
  'badge_awarded',
  // Lot 6c : évaluations, jamais d'e-mail ; décision de modération toujours interne (non
  // désactivable : hors INFO_KINDS)
  'review_available',
  'review_published',
  'review_response_received',
  'review_moderation',
  // Lot 7f : messages ordinaires regroupés par salon (e-mail = récapitulatif dédié)
  'chat_messages',
  // Lot 7g : fichier refusé par l'antivirus (information interne du déposant)
  'attachment_rejected',
  // Lot 7i : signalement à examiner par l'équipe (interne seule)
  'chat_report_received',
] as notification_kind[]);

/**
 * Lot 7f : notifications du chat dont le canal e-mail est décidé par le chat (préférences de
 * chat, silencieux, rôle de l'auteur) et revérifié à l'envoi (`chat-outbox-check.ts`).
 */
export const CHAT_KINDS: ReadonlySet<notification_kind> = new Set([
  'chat_messages',
  'chat_mention',
  'chat_reply',
  'chat_announcement',
  'chat_pinned',
  'chat_digest',
  'chat_expiry_warning',
] as notification_kind[]);

/**
 * Lot 8 (6.8) : favoris et suivis. Préférence interne propre à chaque type ; e-mail seulement si
 * `discoveryEmail` (désactivé par défaut). Alertes de recherches enregistrées : canal e-mail
 * décidé par la recherche (option `email` de `notify`), notification interne toujours créée.
 */
export const DISCOVERY_KINDS: Readonly<
  Partial<Record<notification_kind, keyof NotificationPreferences>>
> = {
  followed_organization_event: 'followedPublication',
  favorite_seat_available: 'favoriteSeat',
  favorite_event_changed: 'favoriteChange',
  favorite_event_cancelled: 'favoriteChange',
  favorite_reminder: 'favoriteReminder',
};

/** Rappels automatiques : validité métier revérifiée juste avant l'envoi de l'e-mail. */
export const REMINDER_KINDS: ReadonlySet<notification_kind> = new Set([
  'mission_reminder',
  'waitlist_offer_reminder',
] as notification_kind[]);

/** Canal e-mail d'une notification selon son type et les préférences du destinataire. */
export function wantsEmail(
  kind: notification_kind,
  prefs: NotificationPreferences,
): boolean {
  if (IN_APP_ONLY_KINDS.has(kind)) return false;
  const discovery = DISCOVERY_KINDS[kind];
  if (discovery) return prefs[discovery] && prefs.discoveryEmail;
  if (kind === 'mission_reminder') return prefs.missionReminderEmail;
  if (kind === 'waitlist_offer_reminder') return prefs.offerReminderEmail;
  if (INFO_KINDS.has(kind)) return prefs.infoInApp && prefs.infoEmail;
  return true;
}

/** Notification interne : seules les informations non indispensables sont désactivables. */
export function wantsInApp(
  kind: notification_kind,
  prefs: NotificationPreferences,
): boolean {
  const discovery = DISCOVERY_KINDS[kind];
  if (discovery) return prefs[discovery];
  return !INFO_KINDS.has(kind) || prefs.infoInApp;
}

export function toPreferences(
  row: {
    mission_reminder_email: boolean;
    offer_reminder_email: boolean;
    info_email: boolean;
    info_in_app: boolean;
    followed_publication?: boolean;
    favorite_seat?: boolean;
    favorite_change?: boolean;
    favorite_reminder?: boolean;
    discovery_email?: boolean;
  } | null,
): NotificationPreferences {
  if (!row) return { ...DEFAULT_PREFERENCES };
  return {
    missionReminderEmail: row.mission_reminder_email,
    offerReminderEmail: row.offer_reminder_email,
    infoEmail: row.info_email,
    infoInApp: row.info_in_app,
    followedPublication: row.followed_publication ?? true,
    favoriteSeat: row.favorite_seat ?? true,
    favoriteChange: row.favorite_change ?? true,
    favoriteReminder: row.favorite_reminder ?? false,
    discoveryEmail: row.discovery_email ?? false,
  };
}

/** Préférences de plusieurs comptes en une requête (absentes = valeurs par défaut). */
export async function loadPreferences(
  db: Db,
  userIds: number[],
): Promise<Map<number, NotificationPreferences>> {
  const ids = [...new Set(userIds)];
  const rows = ids.length
    ? await db.notification_preference.findMany({
        where: { user_id: { in: ids } },
      })
    : [];
  const map = new Map(ids.map((id) => [id, { ...DEFAULT_PREFERENCES }]));
  for (const row of rows) map.set(row.user_id, toPreferences(row));
  return map;
}
