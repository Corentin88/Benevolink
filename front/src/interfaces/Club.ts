import type { Image } from "./Image";
import type { PublicImage } from "./ImageAsset";
import type { Address } from "./Address";

/** Cycle de vie d'une association (jalon 2a). */
export type ClubStatus = "active" | "archived" | "suspended";
/** Vérification interne par l'équipe Bénévolink (pas une certification officielle). */
export type ClubVerification = "unverified" | "verified";
/** Rôle de l'utilisateur courant dans l'association, calculé par l'API. */
export type ClubRole = "owner" | "manager";

/** Fiche association (GET /club/:id) : `myRole` est null pour un visiteur ou un non-membre. */
export interface Club {
    id: number;
    name: string;
    demo?: boolean;
    address: Address;
    user_id: number;
    description: string;
    status: ClubStatus;
    verification: ClubVerification;
    domains: string[];
    /** Anciennes images par URL externe (lecture seule) */
    medias: Image[];
    /** Images téléversées en service */
    logo?: PublicImage | null;
    cover?: PublicImage | null;
    myRole?: ClubRole | null;
    /** Exposé uniquement aux membres et aux admins */
    suspension_reason?: string | null;
    /** Demande de transfert en attente — exposée uniquement au propriétaire et aux admins */
    pendingTransfer?: { id: number; to_user_id: number; created_at: string } | null;
}

/** Association dont je suis propriétaire ou gestionnaire (GET /club/mine). */
export interface MyClub extends Club {
    myRole: ClubRole;
    archived_at: string | null;
    suspended_at: string | null;
    suspension_reason: string | null;
}

/** Ligne de la liste d'administration (GET /club, réservé aux admins). */
export interface AdminClubSummary {
    id: number;
    name: string;
    status: ClubStatus;
    verification: ClubVerification;
    verified_at: string | null;
    suspended_at: string | null;
    suspension_reason: string | null;
    created_at: string;
    address: { city: string; postal_code: string };
    user: { id: number; mail: string };
    _count: { event: number };
}

/** Réponse des actions de cycle de vie (archive, réactivation, vérification, suspension). */
export interface ClubLifecycleState {
    id: number;
    status: ClubStatus;
    verification: ClubVerification;
    archived_at: string | null;
    suspended_at: string | null;
    suspension_reason: string | null;
}

/** Événement publié à venir qui bloque l'archivage (409). */
export interface ArchiveBlockingEvent {
    id: number;
    name: string;
    start: string;
}

/** Membre de l'équipe (GET /club/:id/managers). */
export interface ClubManager {
    userId: number;
    role: ClubRole;
    first_name: string | null;
    last_name: string | null;
    /** Visible uniquement par le propriétaire (et un admin) */
    mail?: string;
    /** Date d'ajout comme gestionnaire (null pour le propriétaire) */
    since: string | null;
}

/** Invitation envoyée, en attente (GET /club/:id/invitations). */
export interface ClubInvitation {
    id: number;
    mail: string;
    expires_at: string;
    created_at: string;
}

/** Invitation reçue (GET /club/invitations/me). */
export interface MyInvitation {
    id: number;
    organization: { id: number; name: string };
    invited_by: { first_name: string | null; last_name: string | null };
    expires_at: string;
    created_at: string;
}

/** Demande de transfert de propriété reçue (GET /club/transfers/me). */
export interface MyTransfer {
    id: number;
    organization: { id: number; name: string };
    from_user: { id: number; first_name: string | null; last_name: string | null };
    created_at: string;
}

/** Demande de transfert créée (POST /club/:id/transfer). */
export interface OwnershipTransfer {
    id: number;
    organization_id: number;
    from_user_id: number;
    to_user_id: number;
    status: "pending" | "accepted" | "declined" | "cancelled";
    created_at: string;
    decided_at: string | null;
}

export interface MembershipAccepted {
    organizationId: number;
    role: ClubRole;
}
