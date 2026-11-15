import { api } from "../utils/axios-client";

export class ProfileApi {

  static async getMyProfile() {
    const { data } = await api.get("/profil/me");
    return data;
  }

  static async createProfile(body: unknown) {
    const { data } = await api.post("/profil", body);
    return data;
  }

  static async updateProfile(body: unknown) {
    const { data } = await api.patch("/profil/modifyProfil", body);
    return data;
  }
  static async updateProfileByAdmin(userId: number, body: unknown) {
    const { data } = await api.patch(`/profil/admin/${userId}`, body);
    return data;
  }
  static async updateCredentialsByAdmin(userId: number, body: { mail?: string; password?: string }) {
    const { data } = await api.patch(`/user/admin/${userId}/credentials`, body);
    return data;
  }
//   static async deleteUser(userId: number): Promise<void> {
//   await api.delete(`/user/${userId}`);
// }
static async createUserByAdmin(body: {
  mail: string;
  password: string;
  role: "volunteer" | "organisator" | "admin";
  profil: { first_name: string; last_name: string };
}) {
  // Route administrative dédiée (protégée par le rôle admin côté serveur)
  const { data } = await api.post("/user", body);
  return data;
}
}
