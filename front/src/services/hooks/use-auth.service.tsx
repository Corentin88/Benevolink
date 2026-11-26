import { useMutation, useQueryClient } from "@tanstack/react-query";

import { AuthApi } from "../api/auth.api";
import type {
  AuthResponse,
  MeResponse,
  LoginFormData,
  SignupData,
  VerificationSentResponse,
  VerifyEmailResponse,
  ForgotPasswordResponse,
  ResetPasswordPayload,
  ResetPasswordResponse,
} from "../../interfaces/User";
import { getApiErrorCode } from "../utils/api-error";
import { useAuthStore } from "../../store/auth.store";
import { useNavigate } from "react-router";
import { useEffect } from "react";
import { restoreSession } from "../utils/session";


export function useSignin() {
  const setSession = useAuthStore((state) => state.setSession);
  const queryClient = useQueryClient();

  return useMutation<AuthResponse, Error, LoginFormData>({
    mutationFn: (payload) => AuthApi.signin(payload),
    onSuccess: (res) => {
      setSession(res.user, res.accessToken);
      // Données mises en cache en tant que visiteur (compte, droits…) : relues avec la session
      queryClient.invalidateQueries();
    },
  });
}

export function useSignup() {
  return useMutation<MeResponse, Error, SignupData>({
    mutationFn: (payload) => AuthApi.signup(payload),
  });
}

/**
 * Restauration de la session au chargement d'une page (rechargement, lien direct) via le cookie
 * httpOnly. Partagée : un seul refresh, quel que soit le nombre de composants qui l'utilisent.
 * `isLoading` : vérification en cours (aucun jeton en mémoire, restauration pas encore aboutie).
 */
export function useRefreshToken() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const sessionChecked = useAuthStore((state) => state.sessionChecked);

  useEffect(() => {
    void restoreSession();
  }, []);

  return { isLoading: !accessToken && !sessionChecked };
}

export function useLogout() {
  const signOut = useAuthStore((state) => state.signOut);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => AuthApi.logout(),
    // onSettled : la session locale est vidée même si l'API échoue (jeton expiré,
    // réseau coupé) — sinon l'utilisateur resterait « connecté » côté interface.
    // `signOut` (et non clearAuth) : la page privée quittée renvoie vers l'accueil, pas vers
    // /login (<PrivateRoute> lit `signedOut`).
    onSettled: () => {
      signOut();
      queryClient.clear();
      navigate("/", { replace: true });
    },
  });
}

/**
 * Renvoi de l'e-mail de vérification (utilisateur connecté).
 * 409 EMAIL_ALREADY_VERIFIED : l'adresse est déjà confirmée → le store est mis à jour.
 */
export function useSendVerificationEmail() {
  const setEmailVerified = useAuthStore((state) => state.setEmailVerified);

  return useMutation<VerificationSentResponse, Error, void>({
    mutationFn: () => AuthApi.sendVerification(),
    onError: (error) => {
      if (getApiErrorCode(error) === "EMAIL_ALREADY_VERIFIED") setEmailVerified(true);
    },
  });
}

/** Confirmation de l'adresse via le lien reçu par e-mail (route publique). */
export function useVerifyEmail() {
  const setEmailVerified = useAuthStore((state) => state.setEmailVerified);

  return useMutation<VerifyEmailResponse, Error, string>({
    mutationFn: (token) => AuthApi.verifyEmail(token),
    // Sans effet si personne n'est connecté (setEmailVerified ignore l'absence d'utilisateur)
    onSuccess: () => setEmailVerified(true),
  });
}

/** Demande de réinitialisation : la réponse est toujours un message générique. */
export function useForgotPassword() {
  return useMutation<ForgotPasswordResponse, Error, string>({
    mutationFn: (mail) => AuthApi.forgotPassword(mail),
  });
}

/**
 * Réinitialisation du mot de passe. L'API révoque toutes les sessions :
 * la session locale est vidée comme lors d'une déconnexion.
 */
export function useResetPassword() {
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const queryClient = useQueryClient();

  return useMutation<ResetPasswordResponse, Error, ResetPasswordPayload>({
    mutationFn: (payload) => AuthApi.resetPassword(payload),
    onSuccess: () => {
      clearAuth();
      queryClient.clear();
    },
  });
}
