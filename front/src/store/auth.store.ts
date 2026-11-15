import { create } from "zustand";
import type { User } from "../interfaces/User";

type SafeUser = Omit<User, "password" | "refreshToken" | "mail">;

interface AuthState {
  user: SafeUser | null;
  accessToken: string | null;
  setUser: (user: SafeUser | null) => void;
  setAccessToken: (token: string | null) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  setUser: (user) => set({ user }),
  setAccessToken: (token) => set({ accessToken: token }),
  clearAuth: () => set({ user: null, accessToken: null }),
}));
