import type {
  organization_status,
  organization_verification,
  ownership_transfer_status,
} from 'prisma/generated/prisma/enums';
import type { OrganizationMemberRole } from 'src/auth/access/resource-access.service';

export interface ClubResponse {
  id: number;
  name: string;
  demo?: boolean;
  description: string | null;
  status: organization_status;
  verification: organization_verification;
  user_id: number;

  address: {
    id: number;
    num: string | null;
    street: string | null;
    city: string;
    postal_code: string;
    country: string;
  };
  domains: string[];
  /** Anciennes images par URL (lecture seule, à défaut d'image téléversée) */
  medias: {
    id: number;
    title: string;
    url: string;
  }[];
  logo: OrganizationImage | null;
  cover: OrganizationImage | null;
}

/** Image téléversée en service : `src` + `/w/<largeur>` (largeurs dans `variants`). */
export interface OrganizationImage {
  id: number;
  src: string | null;
  variants: number[];
  width: number;
  height: number;
}

/** GET /club/mine : association avec le rôle de l'utilisateur courant. */
export interface MyClubResponse extends ClubResponse {
  myRole: OrganizationMemberRole;
  archived_at: Date | null;
  suspended_at: Date | null;
  suspension_reason: string | null;
}

/** GET /club/:id : `myRole` est null pour un visiteur ou un non-membre. */
export interface PublicClubResponse extends ClubResponse {
  myRole: OrganizationMemberRole | null;
  /** Renseigné uniquement pour un membre ou un admin (null sinon). */
  suspension_reason?: string | null;
  /** Demande de transfert en attente — renseignée uniquement pour le propriétaire et l'admin. */
  pendingTransfer?: {
    id: number;
    to_user_id: number;
    created_at: Date;
  } | null;
}

/** Ligne de la liste d'administration des associations (GET /club, admin). */
export interface AdminClubSummary {
  id: number;
  name: string;
  status: organization_status;
  verification: organization_verification;
  verified_at: Date | null;
  suspended_at: Date | null;
  suspension_reason: string | null;
  created_at: Date;
  address: { city: string; postal_code: string };
  user: { id: number; mail: string };
  _count: { event: number };
}

/** GET /club/:id/managers */
export interface ClubMemberResponse {
  userId: number;
  role: OrganizationMemberRole;
  first_name: string | null;
  last_name: string | null;
  /** Visible uniquement par le propriétaire (et un admin). */
  mail?: string;
  /** Date d'ajout comme gestionnaire (null pour le propriétaire). */
  since: Date | null;
}

export interface ClubInvitationResponse {
  id: number;
  mail: string;
  expires_at: Date;
  created_at: Date;
}

/** GET /club/invitations/me */
export interface MyInvitationResponse {
  id: number;
  organization: { id: number; name: string };
  invited_by: { first_name: string | null; last_name: string | null };
  expires_at: Date;
  created_at: Date;
}

export interface OwnershipTransferResponse {
  id: number;
  organization_id: number;
  from_user_id: number;
  to_user_id: number;
  status: ownership_transfer_status;
  created_at: Date;
  decided_at: Date | null;
}

/** GET /club/transfers/me */
export interface MyTransferResponse {
  id: number;
  organization: { id: number; name: string };
  from_user: {
    id: number;
    first_name: string | null;
    last_name: string | null;
  };
  created_at: Date;
}
