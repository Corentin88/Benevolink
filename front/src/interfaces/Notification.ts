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
    | "review_moderation";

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
}

export interface NotificationPage {
    items: InAppNotification[];
    nextCursor: number | null;
    unread: number;
}
