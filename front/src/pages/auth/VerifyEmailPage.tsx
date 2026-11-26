import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Building2, CircleCheck, LogIn, MailWarning, UserRound } from "lucide-react";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import { buttonClasses } from "../../components/ui/button.styles";
import ResendVerificationButton from "../../components/ResendVerificationButton";
import { useVerifyEmail } from "../../services/hooks/use-auth.service";
import { getApiErrorStatus } from "../../services/utils/api-error";
import { useAuthStore } from "../../store/auth.store";
import { getSpaceShortcut, getUserSpaces } from "../../config/navigation";
import { consumeUrlToken } from "../../services/utils/url-token";
import { useIsOrganizer } from "../../services/hooks/use-account.service";

/**
 * Confirmation de l'adresse e-mail via le lien reçu : /verifier-email?token=…
 * Le jeton est lu une seule fois, retiré immédiatement de la barre d'adresse
 * (historique, partage d'écran) puis envoyé à l'API une seule fois.
 */
const VerifyEmailPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const isOrganizer = useIsOrganizer();
  const { mutateAsync: verifyToken } = useVerifyEmail();
  // Résultat gardé dans l'état de la page : l'état de la mutation n'était pas toujours répercuté
  // (recette E2E : réponse 200 reçue, page restée sur « Vérification… »)
  const [outcome, setOutcome] = useState<{ status: "pending" | "success" | "error"; error?: unknown }>({ status: "pending" });

  // Jeton conservé en mémoire uniquement ; l'URL est nettoyée dès le premier rendu
  const [token] = useState(consumeUrlToken);
  // Garde-fou StrictMode : l'effet est rejoué en développement, l'appel ne doit partir qu'une fois
  const requested = useRef(false);

  // Resynchronise l'état interne du routeur avec l'URL déjà nettoyée
  useEffect(() => {
    if (location.search) navigate({ pathname: location.pathname, search: "" }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    if (!token || requested.current) return;
    requested.current = true;
    verifyToken(token).then(
      () => setOutcome({ status: "success" }),
      (error: unknown) => setOutcome({ status: "error", error }),
    );
  }, [token, verifyToken]);

  const isPending = !!token && outcome.status === "pending";
  const isSuccess = outcome.status === "success";
  // 400 = lien invalide ou expiré ; autre erreur = problème réseau / serveur
  const isInvalidLink = !token || getApiErrorStatus(outcome.error) === 400;

  const spaceShortcut = getUserSpaces(user, isOrganizer)
    .map((space) => getSpaceShortcut(space, user))
    .find((item) => item !== null);
  // Tout compte peut créer une association une fois son adresse vérifiée
  const canCreateClub = !!user;

  return (
    <div className="px-4 py-12 sm:py-16">
      {/* Aucune URL de cette page n'est transmise comme référent (React 19 place la balise dans <head>) */}
      <meta name="referrer" content="no-referrer" />
      <Card elevated className="max-w-md mx-auto text-center">
        {isPending ? (
          <LoadingState label="Vérification de votre adresse e-mail…" className="py-10" />
        ) : isSuccess ? (
          <div className="py-4">
            <div
              className="w-14 h-14 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center mx-auto mb-4"
              aria-hidden="true"
            >
              <CircleCheck className="w-7 h-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">Adresse e-mail vérifiée</h1>
            <p role="status" className="text-sm text-ink-muted mb-6">
              Merci ! Votre adresse est confirmée.
              {user ? " Vous pouvez désormais créer une association ou accepter une invitation." : " Connectez-vous pour continuer."}
            </p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              {user ? (
                <>
                  {canCreateClub && (
                    <Link to="/club/create" className={buttonClasses({ variant: "primary" })}>
                      <Building2 className="w-4 h-4" aria-hidden="true" />
                      Créer une association
                    </Link>
                  )}
                  <Link
                    to={spaceShortcut?.to ?? "/"}
                    className={buttonClasses({ variant: canCreateClub ? "secondary" : "primary" })}
                  >
                    <UserRound className="w-4 h-4" aria-hidden="true" />
                    Mon espace
                  </Link>
                </>
              ) : (
                <Link to="/login" className={buttonClasses({ variant: "primary" })}>
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  Se connecter
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="py-4">
            <div
              className="w-14 h-14 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4"
              aria-hidden="true"
            >
              <MailWarning className="w-7 h-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-ink mb-2">
              {isInvalidLink ? "Lien invalide ou expiré" : "Vérification impossible"}
            </h1>
            <p role="alert" className="text-sm text-ink-muted mb-6">
              {isInvalidLink
                ? "Ce lien de vérification n'est plus valable. Demandez un nouvel e-mail de vérification."
                : "La vérification n'a pas pu aboutir. Vérifiez votre connexion puis rouvrez le lien reçu par e-mail."}
            </p>
            {user ? (
              <ResendVerificationButton variant="primary" size="md" label="Renvoyer un e-mail" className="items-center" />
            ) : (
              <>
                <p className="text-sm text-ink-muted mb-4">
                  Connectez-vous : vous pourrez renvoyer l'e-mail depuis le bandeau affiché en haut du site.
                </p>
                <Link to="/login" className={buttonClasses({ variant: "primary" })}>
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  Se connecter
                </Link>
              </>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};

export default VerifyEmailPage;
