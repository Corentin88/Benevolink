import axios, { type AxiosInstance } from "axios";
import { useAuthStore }              from "../../store/auth.store";
import { AuthApi }                   from "../api/auth.api";

declare module "axios" {
  interface AxiosRequestConfig {
    /**
     * Désactive la redirection automatique vers /404 : à utiliser pour les actions
     * de gestion, dont le 404 (« aucun transfert en attente », « invitation introuvable »…)
     * doit être affiché dans l'écran courant plutôt que de quitter la page.
     */
    skipNotFoundRedirect?: boolean;
  }
}

function axiosClient(): AxiosInstance {
  const api = axios.create({
    baseURL:         `${import.meta.env.VITE_API_URL}/`,
    withCredentials: true,
  });

  // ---- MUTEX ----
  let isRefreshing                                                                   = false;
  let refreshSubscribers: { resolve: (token: string) => void, reject: () => void }[] = [];

  const subscribeTokenRefresh = (resolve: (token: string) => void, reject: () => void): void => {
    refreshSubscribers.push({ resolve, reject });
  };

  const onRefreshed = (token: string): void => {
    refreshSubscribers.forEach(({ resolve }) => resolve(token));
    refreshSubscribers = [];
  };

  const onRefreshFailed = (): void => {
    refreshSubscribers.forEach(({ reject }) => reject());
    refreshSubscribers = [];
  };

  // ---- REQUEST INTERCEPTOR ----
  api.interceptors.request.use((config) => {
    const { accessToken } = useAuthStore.getState();

    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    return config;
  });

  // ---- RESPONSE INTERCEPTOR ----
  api.interceptors.response.use(
    (res) => res,
    async (error) => {

      // 429 - Rate limit
      if (error.response?.status === 429) {
        const retryAfter = error.response.headers["retry-after"];
        const seconds    = retryAfter ? parseInt(retryAfter, 10) : 60;
        // On garde l'erreur axios (statut, code) : le message métier du serveur (ex. délai de
        // renvoi d'e-mail) est conservé ; seul le message générique du throttler est traduit.
        const data = error.response.data;
        const serverMessage = typeof data?.message === "string" ? data.message : "";
        const message =
          !serverMessage || /ThrottlerException|Too Many Requests/i.test(serverMessage)
            ? `Trop de tentatives. Réessayez dans ${seconds} secondes.`
            : serverMessage;
        error.message = message;
        if (data && typeof data === "object") data.message = message;
        return Promise.reject(error);
      }

      // 401 - Token expiré
      if (error.response?.status === 401 && !error.config._retry) {
        const originalRequest  = error.config;
        originalRequest._retry = true;

        // Un refresh est déjà en cours → on met la requête en attente
        if (isRefreshing) {
          return new Promise((resolve, reject) => {
            subscribeTokenRefresh((newToken) => {
              originalRequest.headers.Authorization = `Bearer ${newToken}`;
              resolve(api(originalRequest));
            }, reject);
          });
        }

        // Personne ne refresh → on pose le verrou et on refresh
        isRefreshing = true;

        try {
          const { accessToken, user }       = await AuthApi.refresh();
          const { setAccessToken, setUser } = useAuthStore.getState();

          setAccessToken(accessToken);
          setUser(user);
          onRefreshed(accessToken);

          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return api(originalRequest);

        } catch (refreshError) {
          onRefreshFailed(); // ✅ rejette toutes les requêtes en attente
          useAuthStore.getState().clearAuth();
          window.location.href = "/login";
          return Promise.reject(refreshError);

        } finally {
          isRefreshing = false;
        }
      }

      // gestion page 403, passe par le session storage pour afficher le toast
      // if (error.response?.status === 403) {
      //   sessionStorage.setItem("toast", JSON.stringify({
      //     message: "Vous n'êtes pas autorisé à accéder à cette page.",
      //     type: "error"
      //   }));
      //   window.location.href = "/404";
      //   return Promise.reject(error);
      // }
      // gestion page 404
      if (error.response?.status === 404 && !error.config?.skipNotFoundRedirect) {
        window.location.href = "/404";
        return Promise.reject(error);
      }

      return Promise.reject(error);
    }
  );

  return api;
}

export const api = axiosClient();
