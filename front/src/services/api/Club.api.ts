import { api } from "../utils/axios-client";
import type { CreateClubForm } from "../../interfaces/CreateClubForm";
import type {
  AdminClubSummary,
  Club,
  ClubInvitation,
  ClubLifecycleState,
  ClubManager,
  ClubStatus,
  ClubVerification,
  MembershipAccepted,
  MyClub,
  MyInvitation,
  MyTransfer,
  OwnershipTransfer,
} from "../../interfaces/Club";

/**
 * Actions de gestion : un 404 éventuel est affiché dans l'écran courant
 * (pas de redirection automatique vers /404, cf. axios-client).
 */
const MANAGE = { skipNotFoundRedirect: true } as const;

export interface AdminClubFilters {
  status?: ClubStatus;
  verification?: ClubVerification;
}

export class ClubApi {
  // ── Lecture ──

  /** Toutes les associations — route réservée aux administrateurs */
  static async getAllForAdmin(filters: AdminClubFilters = {}): Promise<AdminClubSummary[]> {
    const { data } = await api.get("club", { params: filters });
    return data;
  }

  /** Fiche publique (404 → page 404 si l'association n'est pas visible) */
  static async getById(id: number): Promise<Club> {
    const { data } = await api.get(`club/${id}`);
    return data;
  }

  /** Associations dont je suis propriétaire ou gestionnaire */
  static async getMine(): Promise<MyClub[]> {
    const { data } = await api.get("club/mine", MANAGE);
    return data;
  }

  // ── Création / modification / cycle de vie ──

  static async create(payload: CreateClubForm): Promise<Club> {
    const { data } = await api.post("club/create", payload);
    return data;
  }

  static async updateClub(id: number, payload: CreateClubForm): Promise<Club> {
    const { data } = await api.patch(`club/${id}`, payload, MANAGE);
    return data;
  }

  static async archive(id: number): Promise<ClubLifecycleState> {
    const { data } = await api.post(`club/${id}/archive`, undefined, MANAGE);
    return data;
  }

  static async reactivate(id: number): Promise<ClubLifecycleState> {
    const { data } = await api.post(`club/${id}/reactivate`, undefined, MANAGE);
    return data;
  }

  // ── Équipe ──

  static async getManagers(id: number): Promise<ClubManager[]> {
    const { data } = await api.get(`club/${id}/managers`, MANAGE);
    return data;
  }

  /** Le propriétaire retire un gestionnaire ; un gestionnaire peut se retirer lui-même */
  static async removeManager(id: number, userId: number): Promise<void> {
    await api.delete(`club/${id}/managers/${userId}`, MANAGE);
  }

  // ── Invitations envoyées (propriétaire) ──

  static async getInvitations(id: number): Promise<ClubInvitation[]> {
    const { data } = await api.get(`club/${id}/invitations`, MANAGE);
    return data;
  }

  static async invite(id: number, mail: string): Promise<ClubInvitation> {
    const { data } = await api.post(`club/${id}/invitations`, { mail }, MANAGE);
    return data;
  }

  static async revokeInvitation(id: number, invitationId: number): Promise<void> {
    await api.delete(`club/${id}/invitations/${invitationId}`, MANAGE);
  }

  // ── Invitations reçues ──

  static async getMyInvitations(): Promise<MyInvitation[]> {
    const { data } = await api.get("club/invitations/me", MANAGE);
    return data;
  }

  static async acceptInvitation(invitationId: number): Promise<MembershipAccepted> {
    const { data } = await api.post(`club/invitations/${invitationId}/accept`, undefined, MANAGE);
    return data;
  }

  static async declineInvitation(invitationId: number): Promise<void> {
    await api.post(`club/invitations/${invitationId}/decline`, undefined, MANAGE);
  }

  // ── Transfert de propriété ──

  static async requestTransfer(id: number, toUserId: number): Promise<OwnershipTransfer> {
    const { data } = await api.post(`club/${id}/transfer`, { toUserId }, MANAGE);
    return data;
  }

  static async cancelTransfer(id: number): Promise<void> {
    await api.delete(`club/${id}/transfer`, MANAGE);
  }

  static async getMyTransfers(): Promise<MyTransfer[]> {
    const { data } = await api.get("club/transfers/me", MANAGE);
    return data;
  }

  static async acceptTransfer(transferId: number): Promise<MembershipAccepted> {
    const { data } = await api.post(`club/transfers/${transferId}/accept`, undefined, MANAGE);
    return data;
  }

  static async declineTransfer(transferId: number): Promise<void> {
    await api.post(`club/transfers/${transferId}/decline`, undefined, MANAGE);
  }

  // ── Administration ──

  static async setVerification(id: number, verified: boolean): Promise<ClubLifecycleState> {
    const { data } = await api.patch(`club/${id}/verification`, { verified }, MANAGE);
    return data;
  }

  static async suspend(id: number, reason: string): Promise<ClubLifecycleState> {
    const { data } = await api.post(`club/${id}/suspend`, { reason }, MANAGE);
    return data;
  }

  static async unsuspend(id: number): Promise<ClubLifecycleState> {
    const { data } = await api.post(`club/${id}/unsuspend`, undefined, MANAGE);
    return data;
  }
}
