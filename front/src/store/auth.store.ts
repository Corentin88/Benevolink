import { create } from "zustand";
import type { AuthUser } from "../interfaces/User";

type SafeUser = AuthUser;

interface AuthState {
  user: SafeUser | null;
  accessToken: string | null;
  setUser: (user: SafeUser | null) => void;
  setAccessToken: (token: string | null) => void;
  /** Met à jour l'état de vérification de l'e-mail de l'utilisateur connecté (sans effet hors session) */
  setEmailVerified: (verified: boolean) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  setUser: (user) => set({ user }),
  setAccessToken: (token) => set({ accessToken: token }),
  setEmailVerified: (verified) =>
    set((state) => (state.user ? { user: { ...state.user, emailVerified: verified } } : {})),
  clearAuth: () => set({ user: null, accessToken: null }),
}));
