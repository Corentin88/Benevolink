import Alert from "./ui/Alert";
import ResendVerificationButton from "./ResendVerificationButton";

interface EmailNotVerifiedAlertProps {
  /** Action bloquée, ex. « créer une association » */
  action: string;
  className?: string;
}

/**
 * Explication affichée quand une action exige une adresse e-mail vérifiée
 * (403 EMAIL_NOT_VERIFIED de l'API, ou `emailVerified === false` dans la session).
 */
const EmailNotVerifiedAlert = ({ action, className = "" }: EmailNotVerifiedAlertProps) => (
  <Alert tone="warning" title="Adresse e-mail à vérifier" className={className}>
    <p className="mt-0.5">
      Pour {action}, confirmez d'abord votre adresse e-mail en cliquant sur le lien que nous vous avons envoyé.
      Vous ne le trouvez pas ? Renvoyez-le.
    </p>
    <ResendVerificationButton className="mt-2" />
  </Alert>
);

export default EmailNotVerifiedAlert;
