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
    | "attendance_claim_resolved";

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
}

export interface NotificationPage {
    items: InAppNotification[];
    nextCursor: number | null;
    unread: number;
}
