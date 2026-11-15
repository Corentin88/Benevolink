import type { Profil } from "./Profil";

export interface User {
    id?: number;
    mail: string;
    password: string;
    role: "volunteer" | "organisator" | "admin";
}

export interface SignupData {
    mail: string;
    password: string;
    confirmPassword?: string;
    acceptTerms?: boolean;
    role: "volunteer" | "organisator" | "admin";
    profil: Profil;
}

export interface LoginFormData {
  mail: string;
  password: string;
}

export type AuthResponse = {
    accessToken: string,
    user: Omit<User, "password" | "refreshToken" | "mail">
    };

export interface MeResponse {
  user: User;
}

export interface UserSummary {
  id: number;
  mail: string;
  role: "volunteer" | "organisator" | "admin";
  created_at: string;
  profil: Profil[] | null;
}

export interface UserDetails extends UserSummary {
  organization: {
    id: number;
    name: string;
    is_public: boolean;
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
