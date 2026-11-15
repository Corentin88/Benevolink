import { api } from "../utils/axios-client";
import type { LoginFormData, SignupData ,AuthResponse, MeResponse } from "../../interfaces/User";
import axios from "axios";




export class AuthApi {
  static async signin(body: LoginFormData): Promise<AuthResponse> {
    const { data } = await api.post("auth/login", body);
    return data;
  }

  static async signup(body: SignupData): Promise<MeResponse> {
    const { data } = await api.post("auth/signup", body);
    return data;
  }

  static async refresh(): Promise<AuthResponse> {
    const { data } = await axios.get(`${import.meta.env.VITE_API_URL}/auth/refresh-token`, {
      withCredentials: true,
    });

    return data;
  }

  static async logout(): Promise<void> {
    await api.post("auth/logout", {}, { withCredentials: true });
  }
}
