import { Link } from "react-router";
import { useForm } from "react-hook-form";
import { useState } from "react";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import { useLocation, useNavigate } from "react-router";
import type { LoginFormData } from "../interfaces/User";
import { useSignin } from "../services/hooks/use-auth.service";
import { getApiErrorCode, getApiErrorMessage, getApiErrorStatus } from "../services/utils/api-error";

const Login = () => {

  const navigate = useNavigate();
  const location = useLocation();
  const signin = useSignin();
  // Page protégée demandée avant la connexion (chemin interne uniquement, jamais une URL externe)
  const requested = (location.state as { from?: unknown } | null)?.from;
  const redirectTo =
    typeof requested === "string" && requested.startsWith("/") && !requested.startsWith("//") ? requested : "/";
  //Icone pour afficher/cacher le mot de passe
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({ mode: "onChange" }); // Validation en temps réel (onChange)

  const [formError, setFormError] = useState("");
  const onSubmit = async (data: LoginFormData) => {
   try {
      setFormError("");
      await signin.mutateAsync(data);
      // Retour à la page demandée, sinon à l'accueil (compte unique, toutes activités)
      navigate(redirectTo, { replace: true });
    }
    catch (error) {
      // Compte suspendu (403) : le message de l'API est affiché tel quel
      // 429 : trop de tentatives (limite de l'API), à ne pas confondre avec un mot de passe faux
      setFormError(
        getApiErrorCode(error) === "ACCOUNT_SUSPENDED"
          ? getApiErrorMessage(error, "Ce compte est suspendu.")
          : getApiErrorStatus(error) === 429
            ? "Trop de tentatives de connexion. Patientez une minute avant de réessayer."
            : "Email ou mot de passe incorrect",
      );
      return;
    }
};

  return (
    <div className="flex flex-col items-center justify-start px-4 py-24 md:py-24">
      <h1 className="text-2xl md:text-3xl font-bold text-black mb-24 md:mb-12 text-center">
        Connexion
      </h1>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="w-full max-w-xs md:max-w-sm space-y-6"
      >
        <div>
          <label
            htmlFor="mail"
            className="block text-sm font-medium text-black"
          >
            Email:
          </label>
          <div className="mt-2 flex items-center border border-gray-700 rounded-md bg-white/5 pl-3 focus-within:ring-2 focus-within:ring-brand-500">
            <input
              id="mail"
              type="email"
              autoComplete="username"
              aria-invalid={Boolean(errors.mail)}
              aria-describedby={errors.mail ? "login-mail-error" : undefined}
              placeholder="Exemple@domaine.com"
              className="block w-full md:w-80 bg-transparent py-2 pr-3 pl-1 text-sm text-black placeholder-gray-500 focus:outline-none"
              {...register("mail", {
                required: true,
                pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
              })}
            />
          </div>
          {errors.mail && (
            <span id="login-mail-error" role="alert" className="text-red-700 text-xs mt-1 block">
              {errors.mail.type === "required" ? "Email requis" : "Email invalide"}
            </span>
          )}
        </div>
        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-black"
          >
            Mot de passe:
          </label>
          <div className="mt-2 relative flex items-center border border-gray-700 rounded-md bg-white/5 pl-3 focus-within:ring-2 focus-within:ring-brand-500">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "login-password-error" : undefined}
              placeholder="********"
              className="block w-full md:w-80 bg-transparent py-2 pr-3 pl-1 text-sm text-black placeholder-gray-500 focus:outline-none"
              {...register("password", { required: true, minLength: 8 })}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              aria-pressed={showPassword}
              aria-controls="password"
              className="absolute right-2 rounded text-gray-600 hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
            >
              {showPassword ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
            </button>
          </div>
          {errors.password && (
            <span id="login-password-error" role="alert" className="text-red-700 text-xs mt-1 block">
              {errors.password.type === "required" ? "Mot de passe requis" : "Mot de passe trop court (min 8 caractères)"}
            </span>
          )}
          <p className="text-right mt-2">
            <Link
              to="/mot-de-passe-oublie"
              className="text-sm text-green-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 rounded"
            >
              Mot de passe oublié ?
            </Link>
          </p>
        </div>
        <div className="flex flex-col items-center ">
          <button
            type="submit"
            className="rounded-md w-full  mt-4 bg-black px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 transition"
          >
            Se connecter
          </button>
          <p className="text-sm text-black mt-2">
            Pas encore de compte ?{" "}
            <Link to="/Choose-signup" className="text-green-700 underline-offset-2 hover:underline">
              S'inscrire
            </Link>
          </p>
          {formError && <span role="alert" data-cy="login-error" className="text-red-700 text-xs mt-1 block">{formError}</span>}
        </div>
      </form>
    </div>
  );
};

export default Login;
