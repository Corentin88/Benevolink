import { api } from "../utils/axios-client";
import type { CreateClubForm } from "../../interfaces/CreateClubForm";
import type { AdminClubSummary, Club } from "../../interfaces/Club";

export class ClubApi {
  /** Toutes les associations — route réservée aux administrateurs */
  static async getAllForAdmin(): Promise<AdminClubSummary[]> {
    const { data } = await api.get("club");
    return data;
  }
  static async getById(id: number): Promise<Club> {
    const { data } = await api.get(`club/${id}`);
    return data;
  }

  static async getClubByOrganisator(organisatorId: number): Promise<Club[]> {
    const { data } = await api.get(`club/list/${organisatorId}`);
    return data;
  }

  static async create(payload: CreateClubForm): Promise<Club> {
    const { data } = await api.post("club/create", payload);
    return data;
  }

  static async updateClub(id: number, payload: CreateClubForm): Promise<Club> {
    const { data } = await api.patch(`club/${id}`, payload);
    return data;
  }

  static async deleteClub(id: number): Promise<void> {
    await api.delete(`club/${id}`);
  }
}
