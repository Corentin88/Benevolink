import { useState } from "react";
import { MailCheck } from "lucide-react";
import Button from "./ui/Button";
import type { ButtonSize, ButtonVariant } from "./ui/button.styles";
import { useSendVerificationEmail } from "../services/hooks/use-auth.service";
import { getApiErrorCode, getApiErrorMessage } from "../services/utils/api-error";

type Feedback = { tone: "success" | "error"; text: string } | null;

interface ResendVerificationButtonProps {
  label?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

/**
 * Bouton « Renvoyer l'e-mail de vérification » + retour en ligne :
 * 202 → confirmation, 409 → adresse déjà vérifiée (store mis à jour par le hook),
 * 429 → délai à respecter (message de l'API / de l'intercepteur), autre → erreur.
 * Utilisé par le bandeau de vérification, la page /verifier-email,
 * la création d'association et les invitations.
 */
const ResendVerificationButton = ({
  label = "Renvoyer l'e-mail",
  variant = "secondary",
  size = "sm",
  className = "",
}: ResendVerificationButtonProps) => {
  const send = useSendVerificationEmail();
  const [feedback, setFeedback] = useState<Feedback>(null);

  const onClick = () => {
    setFeedback(null);
    send.mutate(undefined, {
      onSuccess: () =>
        setFeedback({
          tone: "success",
          text: "E-mail envoyé. Consultez votre boîte de réception (et vos courriers indésirables).",
        }),
      onError: (error) =>
        setFeedback(
          getApiErrorCode(error) === "EMAIL_ALREADY_VERIFIED"
            ? { tone: "success", text: "Votre adresse e-mail est déjà vérifiée." }
            : { tone: "error", text: getApiErrorMessage(error, "L'envoi de l'e-mail a échoué. Réessayez.") },
        ),
    });
  };

  return (
    <div className={`flex flex-col items-start ${className}`}>
      <Button
        variant={variant}
        size={size}
        loading={send.isPending}
        icon={<MailCheck className="w-4 h-4" aria-hidden="true" />}
        onClick={onClick}
      >
        {label}
      </Button>
      {/* Région toujours présente pour que la confirmation soit annoncée aux lecteurs d'écran */}
      <p role="status" className={`text-xs text-ink-muted ${feedback?.tone === "success" ? "mt-1.5" : ""}`}>
        {feedback?.tone === "success" ? feedback.text : null}
      </p>
      {feedback?.tone === "error" && (
        <p role="alert" className="text-xs text-red-700 mt-1.5">
          {feedback.text}
        </p>
      )}
    </div>
  );
};

export default ResendVerificationButton;
