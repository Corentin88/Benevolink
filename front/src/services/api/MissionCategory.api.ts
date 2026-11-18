import { api } from "../utils/axios-client";

/** Catégorie de mission du catalogue (lot 6b) ; `name` = identifiant stable. */
export interface MissionCategory {
  name: string;
  /** Non nul : catégorie archivée (lisible sur les anciennes missions, plus sélectionnable) */
  archived_at: string | null;
}

export class MissionCategoryApi {
  static async getAll(): Promise<MissionCategory[]> {
    const { data } = await api.get("skill_category");
    return data;
  }
}
