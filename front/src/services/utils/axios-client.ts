import axios, { type AxiosInstance } from "axios";
import { useAuthStore }              from "../../store/auth.store";
import { refreshSession }            from "./session";
import { API_URL }                   from "./api-url";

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
    baseURL:         `${API_URL}/`,
    withCredentials: true,
  });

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

      // 401 - Jeton d'accès expiré ou absent : un seul refresh partagé (refreshSession), puis rejeu.
      // Les routes d'authentification ne déclenchent jamais de refresh (pas de boucle).
      const url: string = error.config?.url ?? "";
      if (error.response?.status === 401 && !error.config._retry && !url.startsWith("auth/")) {
        const originalRequest  = error.config;
        originalRequest._retry = true;
        try {
          const { accessToken } = await refreshSession();
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return api(originalRequest);
        } catch (refreshError) {
          // Session réellement expirée : `refreshSession` vide la session, et <PrivateRoute>
          // renvoie alors les pages privées vers /login (avec retour à la page demandée). Plus de
          // redirection forcée ici : une requête encore en cours après une déconnexion renvoyait
          // l'utilisateur vers /login depuis une page publique.
          return Promise.reject(refreshError);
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
