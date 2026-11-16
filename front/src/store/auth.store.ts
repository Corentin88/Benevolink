import { create } from "zustand";
import type { AuthUser } from "../interfaces/User";

type SafeUser = AuthUser;

interface AuthState {
  user: SafeUser | null;
  /** Jeton d'accès, en mémoire uniquement (le refresh token reste un cookie httpOnly) */
  accessToken: string | null;
  /**
   * La restauration de session au chargement a abouti (succès ou échec). Tant qu'elle est
   * false et qu'aucun jeton n'est en mémoire, les routes protégées attendent au lieu de rediriger.
   */
  sessionChecked: boolean;
  setUser: (user: SafeUser | null) => void;
  setAccessToken: (token: string | null) => void;
  /** Session ouverte (connexion ou refresh réussi) */
  setSession: (user: SafeUser, token: string) => void;
  setSessionChecked: (checked: boolean) => void;
  /** Met à jour l'état de vérification de l'e-mail de l'utilisateur connecté (sans effet hors session) */
  setEmailVerified: (verified: boolean) => void;
  /** Session fermée ou invalide : l'état « vérifié » est conservé (on sait qu'il n'y a pas de session) */
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  sessionChecked: false,
  setUser: (user) => set({ user }),
  setAccessToken: (token) => set({ accessToken: token }),
  setSession: (user, token) => set({ user, accessToken: token, sessionChecked: true }),
  setSessionChecked: (checked) => set({ sessionChecked: checked }),
  setEmailVerified: (verified) =>
    set((state) => (state.user ? { user: { ...state.user, emailVerified: verified } } : {})),
  clearAuth: () => set({ user: null, accessToken: null, sessionChecked: true }),
}));
