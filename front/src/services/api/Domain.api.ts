import { api } from "../utils/axios-client";
import type { Domain } from "../../interfaces/Domain";

export class DomainApi {
  static async getAll(): Promise<Domain[]> {
    const { data } = await api.get("domain");
    return data;
  }

  static async create(name: string): Promise<Domain> {
    const { data } = await api.post("admin/create-domain", { name });
    return data;
  }
  static async update(oldName: string, newName: string): Promise<Domain> {
    const { data } = await api.patch(`admin/update-domain/${oldName}`, { name: newName });
    return data;
  }
  static async delete(name: string): Promise<void> {
    await api.delete(`admin/delete-domain/${name}`);
  }
}
