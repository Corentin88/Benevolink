import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import { AuthApi } from "../api/auth.api";
import type {
  AuthResponse,
  MeResponse,
  LoginFormData,
  SignupData,
} from "../../interfaces/User";
import { useAuthStore } from "../../store/auth.store";
import { useNavigate } from "react-router";
import { useState } from "react";


export function useSignin() {
  const { setUser, setAccessToken } = useAuthStore();
  const queryClient = useQueryClient();

  return useMutation<AuthResponse, Error, LoginFormData>({
    mutationFn: (payload) => AuthApi.signin(payload),
    onSuccess: (res) => {
      setUser(res.user);
      setAccessToken(res.accessToken);

      queryClient.invalidateQueries({ queryKey: ["session"] });
    },
  });
}

export function useSignup() {
  return useMutation<MeResponse, Error, SignupData>({
    mutationFn: (payload) => AuthApi.signup(payload),
  });
}

export function useRefreshToken() {
  const { setUser, setAccessToken, accessToken } = useAuthStore();
  const [hasTriedRefresh, setHasTriedRefresh] = useState(false);

return useQuery({
  queryKey: ["refresh"],
  queryFn: async () => {
    const res = await AuthApi.refresh();
    setUser(res.user);
    setAccessToken(res.accessToken);
    setHasTriedRefresh(true);

    return res;
  },

  enabled: !accessToken && !hasTriedRefresh,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnMount:false,
});

}



export function useLogout() {
  const { clearAuth } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => AuthApi.logout(),
    // onSettled : la session locale est vidée même si l'API échoue (jeton expiré,
    // réseau coupé) — sinon l'utilisateur resterait « connecté » côté interface.
    onSettled: () => {
      clearAuth();
      queryClient.clear();
      navigate("/", { replace: true });
    },
  });
}
