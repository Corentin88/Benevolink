import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router";
import { CircleCheck, Eye, EyeOff, KeyRound, LogIn, MailWarning } from "lucide-react";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Alert from "../../components/ui/Alert";
import { buttonClasses } from "../../components/ui/button.styles";
import { useResetPassword } from "../../services/hooks/use-auth.service";
import { getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import { authFieldClasses } from "./authField.styles";
import { consumeUrlToken } from "../../services/utils/url-token";

interface ResetPasswordForm {
  password: string;
  confirmPassword: string;
}

/** Mêmes règles que l'inscription (components/Authfields.tsx) */
const PASSWORD_MIN_LENGTH = 8;

const linkClasses =
  "text-brand-700 font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded";

/**
 * Choix d'un nouveau mot de passe via le lien reçu : /reinitialiser-mot-de-passe?token=…
 * Le jeton est retiré de la barre d'adresse dès l'ouverture et conservé en mémoire.
 * Après succès, l'API révoque toutes les sessions : la session locale est vidée.
 */
const ResetPasswordPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const reset = useResetPassword();
  // Jeton conservé en mémoire uniquement ; l'URL est nettoyée dès le premier rendu
  const [token] = useState(consumeUrlToken);
  const [showPassword, setShowPassword] = useState(false);
  const [invalidLink, setInvalidLink] = useState(false);
  const [error, setError] = useState("");

  // Resynchronise l'état interne du routeur avec l'URL déjà nettoyée
  useEffect(() => {
    if (location.search) navigate({ pathname: location.pathname, search: "" }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<ResetPasswordForm>({ mode: "onChange" });

  const onSubmit = async ({ password }: ResetPasswordForm) => {
    if (!token) return;
    setError("");
    try {
      await reset.mutateAsync({ token, password });
    } catch (err) {
      if (getApiErrorStatus(err) === 400) setInvalidLink(true);
      else setError(getApiErrorMessage(err, "La modification du mot de passe a échoué. Réessayez."));
    }
  };

  const inputType = showPassword ? "text" : "password";

  let content;
  if (reset.isSuccess) {
    content = (
      <div className="text-center py-4">
        <div
          className="w-14 h-14 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center mx-auto mb-4"
          aria-hidden="true"
        >
          <CircleCheck className="w-7 h-7" />
        </div>
        <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">Mot de passe modifié</h1>
        <p role="status" className="text-sm text-ink-muted mb-6">
          Mot de passe modifié, reconnectez-vous. Par sécurité, toutes vos sessions ouvertes ont été fermées.
        </p>
        <Link to="/login" className={buttonClasses({ variant: "primary" })}>
          <LogIn className="w-4 h-4" aria-hidden="true" />
          Se connecter
        </Link>
      </div>
    );
  } else if (!token || invalidLink) {
    content = (
      <div className="text-center py-4">
        <div
          className="w-14 h-14 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4"
          aria-hidden="true"
        >
          <MailWarning className="w-7 h-7" />
        </div>
        <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">Lien invalide ou expiré</h1>
        <p role="alert" className="text-sm text-ink-muted mb-6">
          Ce lien de réinitialisation n'est plus valable. Faites une nouvelle demande pour recevoir un nouveau lien.
        </p>
        <Link to="/mot-de-passe-oublie" className={buttonClasses({ variant: "primary" })}>
          Demander un nouveau lien
        </Link>
      </div>
    );
  } else {
    content = (
      <>
        <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">Nouveau mot de passe</h1>
        <p className="text-sm text-ink-muted mb-6">
          Choisissez un mot de passe d'au moins {PASSWORD_MIN_LENGTH} caractères.
        </p>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="reset-password" className="text-sm font-medium text-ink block mb-1">
              Nouveau mot de passe
            </label>
            <div className="relative">
              <input
                id="reset-password"
                type={inputType}
                autoComplete="new-password"
                className={`${authFieldClasses} pr-11`}
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "reset-password-error" : undefined}
                {...register("password", {
                  required: "Mot de passe requis",
                  deps: ["confirmPassword"],
                  minLength: { value: PASSWORD_MIN_LENGTH, message: `Minimum ${PASSWORD_MIN_LENGTH} caractères` },
                })}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Masquer les mots de passe" : "Afficher les mots de passe"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-ink-subtle hover:text-ink rounded-r-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            {errors.password && (
              <span id="reset-password-error" className="text-red-700 text-xs mt-1 block">
                {errors.password.message}
              </span>
            )}
          </div>

          <div>
            <label htmlFor="reset-confirm" className="text-sm font-medium text-ink block mb-1">
              Confirmer le mot de passe
            </label>
            <input
              id="reset-confirm"
              type={inputType}
              autoComplete="new-password"
              className={authFieldClasses}
              aria-invalid={!!errors.confirmPassword}
              aria-describedby={errors.confirmPassword ? "reset-confirm-error" : undefined}
              {...register("confirmPassword", {
                required: "Confirmation requise",
                validate: (value) => value === getValues("password") || "Les mots de passe ne correspondent pas",
              })}
            />
            {errors.confirmPassword && (
              <span id="reset-confirm-error" className="text-red-700 text-xs mt-1 block">
                {errors.confirmPassword.message}
              </span>
            )}
          </div>

          {error && <Alert>{error}</Alert>}

          <Button
            type="submit"
            fullWidth
            loading={reset.isPending}
            icon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
          >
            Enregistrer le mot de passe
          </Button>
        </form>

        <p className="text-sm text-ink-muted mt-6 text-center">
          <Link to="/login" className={linkClasses}>
            Retour à la connexion
          </Link>
        </p>
      </>
    );
  }

  return (
    <div className="px-4 py-12 sm:py-16">
      {/* Aucune URL de cette page n'est transmise comme référent (React 19 place la balise dans <head>) */}
      <meta name="referrer" content="no-referrer" />
      <Card elevated className="max-w-md mx-auto">
        {content}
      </Card>
    </div>
  );
};

export default ResetPasswordPage;
