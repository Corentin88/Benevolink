import type { Profil } from "./Profil";

/**
 * Rôle global : "volunteer" (tout compte) ou "admin". L'activité d'organisateur ne dépend
 * pas du rôle mais de l'appartenance à une association (GET /account → isOrganizer).
 */
export interface User {
    id?: number;
    mail: string;
    password: string;
    role: "volunteer" | "admin";
}

export interface SignupData {
    mail: string;
    password: string;
    confirmPassword?: string;
    acceptTerms?: boolean;
    /** Facultatif : l'inscription publique crée toujours un compte bénévole */
    role?: "volunteer";
    profil: Profil;
}

export interface LoginFormData {
  mail: string;
  password: string;
}

/** Utilisateur de session renvoyé par login / signup / refresh-token. */
export type AuthUser = Omit<User, "password" | "refreshToken" | "mail"> & {
    /** Adresse e-mail confirmée (requis pour créer une association ou accepter une invitation) */
    emailVerified: boolean;
};

export type AuthResponse = {
    accessToken: string,
    user: AuthUser
    };

// ── Sécurité du compte (vérification d'e-mail, mot de passe oublié) ──
export interface VerificationSentResponse {
  sent: true;
}

export interface VerifyEmailResponse {
  verified: true;
}

export interface ForgotPasswordResponse {
  message: string;
}

export interface ResetPasswordPayload {
  token: string;
  password: string;
}

export interface ResetPasswordResponse {
  reset: true;
}

export interface MeResponse {
  user: User;
}

export interface UserSummary {
  id: number;
  mail: string;
  role: "volunteer" | "admin";
  created_at: string;
  profil: Profil[] | null;
}

export interface UserDetails extends UserSummary {
  organization: {
    id: number;
    name: string;
    _count: { event: number };
    event: { id: number; name: string; start: string; end: string; status: string }[];
  }[];
  task_assign: {
    task: {
      name: string;
      event: {
        id: number;
        name: string;
        start: string;
        status: string;
      };
    };
  }[];
  feedback_organization: {
    recommendation: boolean;
    description?: string;
    created_at: string;
    task: { name: string };
  }[];
}
