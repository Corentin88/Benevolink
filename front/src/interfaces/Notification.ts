/** Notifications internes (lot 5a, contrat de l'API `/notifications`). */
export type NotificationKind =
    | "application_received"
    | "late_withdrawal_review"
    | "attendance_claim_received"
    | "reconfirmation_answered"
    | "application_accepted"
    | "application_denied"
    | "waitlist_offer"
    | "reconfirmation_requested"
    | "engagement_cancelled"
    | "event_cancelled"
    | "attendance_claim_resolved"
    // Lot 5c : rappels et vie des associations
    | "mission_reminder"
    | "waitlist_offer_reminder"
    | "organization_invitation"
    | "organization_invitation_answered"
    | "organization_transfer_requested"
    | "organization_transfer_answered"
    | "organization_status_changed"
    | "organization_verification_changed"
    // Lot 6b : badge ou palier obtenu
    | "badge_awarded"
    // Lot 6c : évaluations réciproques
    | "review_available"
    | "review_published"
    | "review_response_received"
    | "review_moderation"
    // Lot 7 : conversations et responsabilités événementielles
    | "chat_messages"
    | "chat_mention"
    | "chat_reply"
    | "chat_announcement"
    | "chat_pinned"
    | "chat_digest"
    | "chat_expiry_warning"
    | "event_co_organizer_designated"
    | "event_co_organizer_removed"
    | "principal_transfer_requested"
    | "principal_transfer_answered"
    | "chat_content_removed"
    | "chat_warning"
    | "chat_exclusion"
    | "chat_report_decision"
    | "chat_report_received"
    | "account_suspension"
    // Lot 7g : pièce jointe refusée par l'analyse antivirus
    | "attachment_rejected"
    // Lot 8 : favoris, associations suivies, recherches enregistrées
    | "followed_organization_event"
    | "favorite_seat_available"
    | "favorite_event_changed"
    | "favorite_event_cancelled"
    | "favorite_reminder"
    | "saved_search_alert";

export interface InAppNotification {
    id: number;
    kind: NotificationKind;
    title: string;
    body: string;
    /** Chemin interne ; les droits sont revérifiés par la page ouverte */
    link: string;
    resource_type: string;
    resource_id: number;
    event_id: number | null;
    created_at: string;
    read_at: string | null;
    /** Lot 5d : action encore possible (true), déjà traitée ou expirée (false), information (null) */
    actionable: boolean | null;
}

/** Préférences facultatives (lot 5c) ; le reste n'est pas désactivable. */
export interface NotificationPreferences {
    missionReminderEmail: boolean;
    offerReminderEmail: boolean;
    infoEmail: boolean;
    infoInApp: boolean;
    /** Lot 8 : publication d'une association suivie, place sur un favori, changement sur un favori (internes) */
    followedPublication: boolean;
    favoriteSeat: boolean;
    favoriteChange: boolean;
    /** Rappel de favori (désactivé par défaut) et e-mails de découverte (désactivés par défaut) */
    favoriteReminder: boolean;
    discoveryEmail: boolean;
}

export interface NotificationPage {
    items: InAppNotification[];
    nextCursor: number | null;
    unread: number;
}
