import { api } from "../utils/axios-client";
import type {
  LoginFormData,
  SignupData,
  AuthResponse,
  MeResponse,
  VerificationSentResponse,
  VerifyEmailResponse,
  ForgotPasswordResponse,
  ResetPasswordPayload,
  ResetPasswordResponse,
} from "../../interfaces/User";
import axios from "axios";




export class AuthApi {
  static async signin(body: LoginFormData): Promise<AuthResponse> {
    const { data } = await api.post("auth/login", body);
    return data;
  }

  static async signup(body: SignupData): Promise<MeResponse> {
    const { data } = await api.post("auth/signup", body);
    return data;
  }

  static async refresh(): Promise<AuthResponse> {
    const { data } = await axios.get(`${import.meta.env.VITE_API_URL}/auth/refresh-token`, {
      withCredentials: true,
    });

    return data;
  }

  static async logout(): Promise<void> {
    await api.post("auth/logout", {}, { withCredentials: true });
  }

  // ── Vérification de l'adresse e-mail ──
  // skipNotFoundRedirect : une erreur doit s'afficher dans l'écran courant, jamais rediriger vers /404.

  /** Renvoie l'e-mail de vérification à l'utilisateur connecté (202, 409 déjà vérifiée, 429 trop rapproché). */
  static async sendVerification(): Promise<VerificationSentResponse> {
    const { data } = await api.post("auth/verify-email/send", undefined, { skipNotFoundRedirect: true });
    return data;
  }

  /** Confirme l'adresse à partir du jeton reçu par e-mail (400 si invalide ou expiré). */
  static async verifyEmail(token: string): Promise<VerifyEmailResponse> {
    const { data } = await api.post("auth/verify-email", { token }, { skipNotFoundRedirect: true });
    return data;
  }

  // ── Mot de passe oublié ──

  /** Toujours 202 avec un message générique : ne révèle jamais si l'adresse existe. */
  static async forgotPassword(mail: string): Promise<ForgotPasswordResponse> {
    const { data } = await api.post("auth/password/forgot", { mail }, { skipNotFoundRedirect: true });
    return data;
  }

  /** Nouveau mot de passe ; toutes les sessions sont ensuite révoquées côté API. */
  static async resetPassword(body: ResetPasswordPayload): Promise<ResetPasswordResponse> {
    const { data } = await api.post("auth/password/reset", body, { skipNotFoundRedirect: true });
    return data;
  }
}
