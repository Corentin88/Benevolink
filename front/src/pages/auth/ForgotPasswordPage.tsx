import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Send } from "lucide-react";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Alert from "../../components/ui/Alert";
import { useForgotPassword } from "../../services/hooks/use-auth.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { authFieldClasses } from "./authField.styles";

interface ForgotPasswordForm {
  mail: string;
}

/**
 * Demande d'un lien de réinitialisation. La réponse de l'API est toujours un
 * message générique : l'écran n'indique jamais si l'adresse possède un compte.
 */
const ForgotPasswordPage = () => {
  const forgot = useForgotPassword();
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordForm>({ mode: "onTouched" });

  const onSubmit = async ({ mail }: ForgotPasswordForm) => {
    setError("");
    setConfirmation("");
    try {
      const res = await forgot.mutateAsync(mail.trim());
      setConfirmation(
        res.message ||
          "Si un compte correspond à cette adresse, un e-mail contenant un lien de réinitialisation vient d'être envoyé.",
      );
    } catch (err) {
      setError(getApiErrorMessage(err, "La demande n'a pas pu être envoyée. Réessayez."));
    }
  };

  return (
    <div className="px-4 py-12 sm:py-16">
      <Card elevated className="max-w-md mx-auto">
        <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">Mot de passe oublié</h1>
        <p className="text-sm text-ink-muted mb-6">
          Indiquez l'adresse e-mail de votre compte : nous vous enverrons un lien pour choisir un nouveau mot de passe.
        </p>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="forgot-mail" className="text-sm font-medium text-ink block mb-1">
              Adresse e-mail
            </label>
            <input
              id="forgot-mail"
              type="email"
              autoComplete="email"
              placeholder="exemple@domaine.com"
              className={authFieldClasses}
              aria-invalid={!!errors.mail}
              aria-describedby={errors.mail ? "forgot-mail-error" : undefined}
              {...register("mail", {
                required: "L'adresse e-mail est requise",
                pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: "Adresse e-mail invalide" },
              })}
            />
            {errors.mail && (
              <span id="forgot-mail-error" className="text-red-700 text-xs mt-1 block">
                {errors.mail.message}
              </span>
            )}
          </div>

          {/* Région toujours présente : la confirmation générique (Alert role="status") y est annoncée */}
          <div aria-live="polite" className={confirmation ? "" : "-mt-4"}>{confirmation && <Alert tone="success">{confirmation}</Alert>}</div>
          {error && <Alert>{error}</Alert>}

          <Button
            type="submit"
            fullWidth
            loading={forgot.isPending}
            icon={<Send className="w-4 h-4" aria-hidden="true" />}
          >
            Envoyer le lien
          </Button>
        </form>

        <p className="text-sm text-ink-muted mt-6 text-center">
          <Link to="/login" className="text-brand-700 font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded">
            Retour à la connexion
          </Link>
        </p>
      </Card>
    </div>
  );
};

export default ForgotPasswordPage;
