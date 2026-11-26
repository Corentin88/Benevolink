import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { CircleCheck, LogIn, MailWarning, Settings } from "lucide-react";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import { buttonClasses } from "../../components/ui/button.styles";
import { useConfirmEmailChange } from "../../services/hooks/use-account.service";
import { getApiErrorStatus } from "../../services/utils/api-error";
import { consumeUrlToken } from "../../services/utils/url-token";
import { useAuthStore } from "../../store/auth.store";

/**
 * Confirmation d'un changement d'adresse e-mail : /confirmer-email?token=…
 * Même schéma de sécurité que VerifyEmailPage : jeton lu une fois, retiré de l'URL,
 * envoyé à l'API une seule fois.
 */
const ConfirmEmailChangePage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const { mutateAsync: confirmToken } = useConfirmEmailChange();
  // Résultat gardé dans l'état de la page (même défaut que la vérification d'adresse : état de la
  // mutation non répercuté après la réponse)
  type Outcome = Awaited<ReturnType<typeof confirmToken>>;
  const [outcome, setOutcome] = useState<{ status: "pending" | "success" | "error"; data?: Outcome; error?: unknown }>({
    status: "pending",
  });

  const [token] = useState(consumeUrlToken);
  const requested = useRef(false);

  useEffect(() => {
    if (location.search) navigate({ pathname: location.pathname, search: "" }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    if (!token || requested.current) return;
    requested.current = true;
    confirmToken(token).then(
      (data) => setOutcome({ status: "success", data }),
      (error: unknown) => setOutcome({ status: "error", error }),
    );
  }, [token, confirmToken]);

  const isPending = !!token && outcome.status === "pending";
  const status = getApiErrorStatus(outcome.error);
  const isInvalidLink = !token || status === 400;
  const isTaken = status === 409;

  const title = isTaken
    ? "Adresse déjà utilisée"
    : isInvalidLink
      ? "Lien invalide ou expiré"
      : "Confirmation impossible";
  const message = isTaken
    ? "Cette adresse est désormais utilisée par un autre compte. Votre adresse actuelle reste inchangée : choisissez-en une autre depuis vos paramètres."
    : isInvalidLink
      ? "Ce lien n'est plus valable. Refaites la demande de changement d'adresse depuis vos paramètres."
      : "Le changement n'a pas pu aboutir. Vérifiez votre connexion puis rouvrez le lien reçu par e-mail.";

  return (
    <div className="px-4 py-12 sm:py-16">
      <meta name="referrer" content="no-referrer" />
      <Card elevated className="max-w-md mx-auto text-center">
        {isPending ? (
          <LoadingState label="Confirmation de votre nouvelle adresse…" className="py-10" />
        ) : outcome.status === "success" && outcome.data ? (
          <div className="py-4">
            <div
              className="w-14 h-14 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center mx-auto mb-4"
              aria-hidden="true"
            >
              <CircleCheck className="w-7 h-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">Adresse e-mail modifiée</h1>
            <p role="status" className="text-sm text-ink-muted mb-6 break-words">
              Votre nouvelle adresse est <strong className="text-ink break-all">{outcome.data.mail}</strong>. Utilisez-la
              désormais pour vous connecter.
            </p>
            <Link to={user ? "/parametres" : "/login"} className={buttonClasses({ variant: "primary" })}>
              {user ? <Settings className="w-4 h-4" aria-hidden="true" /> : <LogIn className="w-4 h-4" aria-hidden="true" />}
              {user ? "Paramètres du compte" : "Se connecter"}
            </Link>
          </div>
        ) : (
          <div className="py-4">
            <div
              className="w-14 h-14 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4"
              aria-hidden="true"
            >
              <MailWarning className="w-7 h-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">{title}</h1>
            <p role="alert" className="text-sm text-ink-muted mb-6">
              {message}
            </p>
            <Link to={user ? "/parametres" : "/login"} className={buttonClasses({ variant: "primary" })}>
              {user ? <Settings className="w-4 h-4" aria-hidden="true" /> : <LogIn className="w-4 h-4" aria-hidden="true" />}
              {user ? "Paramètres du compte" : "Se connecter"}
            </Link>
          </div>
        )}
      </Card>
    </div>
  );
};

export default ConfirmEmailChangePage;
