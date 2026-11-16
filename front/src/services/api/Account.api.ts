import { api } from "../utils/axios-client";
import type {
  AccountOverview,
  AdminSkill,
  ChangePasswordPayload,
  DeleteAccountPayload,
  DeletionPreview,
  SkillStatus,
  Mission,
  RequestEmailChangePayload,
  SkillLevel,
  SkillLevelInput,
} from "../../interfaces/Account";

/** Compte de l'utilisateur connecté : aucune route ne prend d'identifiant. */
export class AccountApi {
  static async get(): Promise<AccountOverview> {
    const { data } = await api.get("/account");
    return data;
  }

  /** Renvoie un nouveau jeton d'accès ; les autres sessions sont révoquées. */
  static async changePassword(body: ChangePasswordPayload): Promise<{ accessToken: string }> {
    const { data } = await api.patch("/account/password", body);
    return data;
  }

  static async requestEmailChange(body: RequestEmailChangePayload): Promise<{ pendingMail: string }> {
    const { data } = await api.post("/account/email", body);
    return data;
  }

  static async cancelEmailChange(): Promise<{ cancelled: true }> {
    const { data } = await api.delete("/account/email");
    return data;
  }

  /** Route publique : lien reçu à la nouvelle adresse. */
  static async confirmEmailChange(token: string): Promise<{ mail: string }> {
    const { data } = await api.post("/account/email/confirm", { token });
    return data;
  }

  static async getMySkills(): Promise<SkillLevel[]> {
    const { data } = await api.get("/profil/me/skills");
    return data;
  }

  static async replaceMySkills(skills: SkillLevelInput[]): Promise<SkillLevel[]> {
    const { data } = await api.put("/profil/me/skills", { skills });
    return data;
  }

  static async getMyDomains(): Promise<string[]> {
    const { data } = await api.get("/profil/me/domains");
    return data;
  }

  static async replaceMyDomains(domains: string[]): Promise<string[]> {
    const { data } = await api.put("/profil/me/domains", { domains });
    return data;
  }

  static async getMyMissions(): Promise<Mission[]> {
    const { data } = await api.get("/profil/me/missions");
    return data;
  }

  static async deletionPreview(): Promise<DeletionPreview> {
    const { data } = await api.get("/account/deletion");
    return data;
  }

  /** Anonymisation du compte connecté ; la session est fermée côté serveur. */
  static async deleteAccount(body: DeleteAccountPayload): Promise<{ deleted: true; archivedOrganizations: number[] }> {
    const { data } = await api.delete("/account/deletion", { data: body });
    return data;
  }

  // ── Administration du catalogue de compétences ──
  static async adminSkills(status?: SkillStatus): Promise<AdminSkill[]> {
    const { data } = await api.get("/admin/skills", { params: status ? { status } : undefined });
    return data;
  }

  static async adminCreateSkill(name: string): Promise<AdminSkill> {
    const { data } = await api.post("/admin/skills", { name });
    return data;
  }

  static async adminSetSkillStatus(name: string, status: "approved" | "rejected"): Promise<AdminSkill> {
    const { data } = await api.patch(`/admin/skills/${encodeURIComponent(name)}/status`, { status });
    return data;
  }

  static async adminMergeSkill(name: string, into: string): Promise<{ merged: string; into: string }> {
    const { data } = await api.post(`/admin/skills/${encodeURIComponent(name)}/merge`, { into });
    return data;
  }

  /** Suggestions du catalogue de compétences publiées (20 max). */
  static async searchSkills(q: string): Promise<string[]> {
    const { data } = await api.get("/skill", { params: { q } });
    return data;
  }
}