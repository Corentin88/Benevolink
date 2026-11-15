import Alert from "./ui/Alert";
import ResendVerificationButton from "./ResendVerificationButton";
import { useAuthStore } from "../store/auth.store";

/**
 * Bandeau non bloquant affiché sous la barre de navigation tant que l'adresse
 * e-mail de l'utilisateur connecté n'est pas vérifiée. Disparaît dès que le
 * store passe `emailVerified` à true (lien confirmé ou 409 « déjà vérifiée »).
 */
const EmailVerificationBanner = () => {
  const mustVerify = useAuthStore((state) => state.user?.emailVerified === false);

  if (!mustVerify) return null;

  return (
    <div className="px-4 sm:px-6 lg:px-8 pt-3">
      <Alert tone="info" className="max-w-7xl mx-auto">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
          <p>Vérifiez votre adresse e-mail pour créer une association ou accepter une invitation.</p>
          <ResendVerificationButton className="shrink-0" />
        </div>
      </Alert>
    </div>
  );
};

export default EmailVerificationBanner;
