import { api } from "../utils/axios-client";
import type {
  AccountOverview,
  ChangePasswordPayload,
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

  /** Suggestions du catalogue de compétences (20 max). */
  static async searchSkills(q: string): Promise<string[]> {
    const { data } = await api.get("/skill", { params: { q } });
    return data;
  }
}