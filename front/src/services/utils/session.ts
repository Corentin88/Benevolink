import axios from "axios";
import type { AuthResponse } from "../../interfaces/User";
import { useAuthStore } from "../../store/auth.store";
import { API_URL } from "./api-url";

/**
 * Renouvellement de session « single-flight » : un seul appel à /auth/refresh-token à la fois
 * pour toute l'application (restauration au chargement, intercepteur 401, routes protégées).
 *
 * Le serveur fait tourner le refresh token à chaque appel : deux appels simultanés avec le même
 * cookie font échouer le second (jeton déjà remplacé) et fermaient la session. Tous les
 * appelants partagent donc la même promesse.
 */
let inflight: Promise<AuthResponse> | null = null;

export function refreshSession(): Promise<AuthResponse> {
  if (!inflight) {
    inflight = axios
      .get<AuthResponse>(`${API_URL}/auth/refresh-token`, { withCredentials: true })
      .then(({ data }) => {
        useAuthStore.getState().setSession(data.user, data.accessToken);
        return data;
      })
      .catch((error: unknown) => {
        const store = useAuthStore.getState();
        // 401 : session réellement invalide (cookie absent, expiré, révoqué) → fermée.
        // Autre échec (réseau, 429) : la session n'est pas déclarée invalide.
        // 403 ACCOUNT_SUSPENDED (compte suspendu) : session fermée aussi
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        const code = axios.isAxiosError(error) ? (error.response?.data as { code?: unknown } | undefined)?.code : undefined;
        if (status === 401 || (status === 403 && code === "ACCOUNT_SUSPENDED")) store.clearAuth();
        else store.setSessionChecked(true);
        throw error;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/**
 * Restauration au chargement d'une page (rechargement, lien direct) : sans jeton en mémoire,
 * tente un refresh via le cookie httpOnly. Ne lève jamais : un échec signifie « pas de session ».
 */
export async function restoreSession(): Promise<void> {
  const { accessToken, sessionChecked } = useAuthStore.getState();
  if (accessToken || sessionChecked) return;
  try {
    await refreshSession();
  } catch {
    // Pas de session valide : état « vérifié, anonyme » posé par refreshSession
  }
}
