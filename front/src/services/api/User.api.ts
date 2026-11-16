import { api } from "../utils/axios-client";
import type { UserDetails, UserSummary } from "../../interfaces/User";

export class UserApi {
    static async getAll(): Promise<UserSummary[]> {
        const { data } = await api.get("user");
        return data;
    }

    static async getDetails(id: number): Promise<UserDetails> {
        const { data } = await api.get(`user/${id}/details`);
        return data;

    }

    static async updateRole(id: number, role: "volunteer" | "admin"): Promise<void> {
        try {
          const {data}  = await api.patch(`user/${id}/role`, { role });
          return data;
        } catch (error) {
            console.error("Erreur lors de la mise à jour du rôle:", error);
            throw error;
        }
    }

    /** Anonymisation (BL-IDENT-04) : les associations actives possédées sont archivées. */
    static async delete(id: number): Promise<void> {
        await api.delete(`user/${id}`, { data: { archiveOwnedOrganizations: true } });
    }
}
