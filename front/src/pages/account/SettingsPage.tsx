import { useState } from "react";
import { Link } from "react-router";
import { useForm } from "react-hook-form";
import { Bell, LogOut, Mail, ShieldAlert, ShieldCheck, UserRound } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Badge from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { buttonClasses } from "../../components/ui/button.styles";
import {
  useAccount,
  useCancelEmailChange,
  useChangePassword,
  useRequestEmailChange,
} from "../../services/hooks/use-account.service";
import { useLogout } from "../../services/hooks/use-auth.service";
import { getApiErrorMessage, getApiErrorStatus } from "../../services/utils/api-error";
import DeleteAccountSection from "./DeleteAccountSection";
import NotificationPreferencesSection from "./NotificationPreferencesSection";
import ChatPreferencesSection from "./ChatPreferencesSection";
import HomePreferencesSection from "./HomePreferencesSection";
import PrivacySection from "./PrivacySection";
import AccessibilitySettingsSection from "./AccessibilitySettingsSection";
import PlacesSection from "../../components/places/PlacesSection";

const inputClass = "input input-bordered w-full bg-surface text-ink";

const Field = ({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="block text-sm font-medium text-ink mb-1">{label}</span>
    {children}
    {error && (
      <span role="alert" className="block text-xs text-red-700 mt-1">
        {error}
      </span>
    )}
  </label>
);

interface EmailForm {
  mail: string;
  currentPassword: string;
}

const EmailSection = () => {
  const { data: account, isLoading, isError, error, refetch } = useAccount();
  const request = useRequestEmailChange();
  const cancel = useCancelEmailChange();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EmailForm>({ defaultValues: { mail: "", currentPassword: "" } });

  const onSubmit = (values: EmailForm) =>
    request.mutate(
      { mail: values.mail.trim(), currentPassword: values.currentPassword },
      {
        onSuccess: ({ pendingMail }) => {
          setSentTo(pendingMail);
          reset();
        },
      },
    );

  const requestError = request.isError
    ? getApiErrorStatus(request.error) === 429
      ? "Une demande vient d'être envoyée. Patientez une minute avant d'en faire une nouvelle."
      : getApiErrorMessage(request.error, "Impossible de demander le changement d'adresse.")
    : null;

  return (
    <Card elevated as="section">
      <SectionHeader as="h2" className="!mb-4" title="Adresse e-mail" />
      {isLoading ? (
        <LoadingState label="Chargement du compte…" className="py-6" />
      ) : isError || !account ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(error, "Impossible de charger votre compte.")}</Alert>
          <Button variant="secondary" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Mail className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
            <span className="text-sm text-ink break-all">{account.mail}</span>
            <Badge tone={account.emailVerified ? "brand" : "warning"} dot>
              {account.emailVerified ? "Vérifiée" : "Non vérifiée"}
            </Badge>
          </div>

          {account.pendingMail ? (
            <Alert tone="info" title="Changement en attente de confirmation">
              <p className="break-all">
                Un e-mail a été envoyé à <strong>{account.pendingMail}</strong>. Ouvrez le lien qu&apos;il contient pour confirmer.
                Votre adresse actuelle reste active jusqu&apos;à cette confirmation.
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-2"
                loading={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                Annuler le changement
              </Button>
              {cancel.isError && (
                <p role="alert" className="text-red-700 mt-2">
                  {getApiErrorMessage(cancel.error, "Impossible d'annuler le changement.")}
                </p>
              )}
            </Alert>
          ) : (
            <>
              {sentTo && (
                <Alert tone="success">
                  <span className="break-all">Un e-mail de confirmation a été envoyé à {sentTo}.</span>
                </Alert>
              )}
              <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
                <p className="text-sm text-ink-muted">
                  Le changement ne prend effet qu&apos;après confirmation par e-mail sur la nouvelle adresse.
                </p>
                <Field label="Nouvelle adresse e-mail" error={errors.mail?.message}>
                  <input
                    type="email"
                    autoComplete="email"
                    className={inputClass}
                    {...register("mail", {
                      required: "Adresse obligatoire.",
                      pattern: { value: /^\S+@\S+\.\S+$/, message: "Adresse e-mail invalide." },
                    })}
                  />
                </Field>
                <Field label="Mot de passe actuel" error={errors.currentPassword?.message}>
                  <input
                    type="password"
                    autoComplete="current-password"
                    className={inputClass}
                    {...register("currentPassword", { required: "Mot de passe obligatoire." })}
                  />
                </Field>
                {requestError && <Alert>{requestError}</Alert>}
                <Button type="submit" loading={request.isPending}>
                  Envoyer le lien de confirmation
                </Button>
              </form>
            </>
          )}
        </div>
      )}
    </Card>
  );
};

interface PasswordForm {
  currentPassword: string;
  newPassword: string;
  confirm: string;
}

const PasswordSection = () => {
  const change = useChangePassword();
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    getValues,
    formState: { errors },
  } = useForm<PasswordForm>({ defaultValues: { currentPassword: "", newPassword: "", confirm: "" } });

  const onSubmit = (values: PasswordForm) => {
    setDone(false);
    change.mutate(
      { currentPassword: values.currentPassword, newPassword: values.newPassword },
      {
        onSuccess: () => {
          setDone(true);
          reset();
        },
      },
    );
  };

  const failure = change.isError
    ? getApiErrorStatus(change.error) === 429
      ? "Trop de tentatives. Réessayez dans quelques minutes."
      : getApiErrorMessage(change.error, "Impossible de modifier le mot de passe.")
    : null;

  return (
    <Card elevated as="section">
      <SectionHeader as="h2" className="!mb-4" title="Mot de passe" />
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
        <Field label="Mot de passe actuel" error={errors.currentPassword?.message}>
          <input
            type="password"
            autoComplete="current-password"
            className={inputClass}
            {...register("currentPassword", { required: "Mot de passe obligatoire." })}
          />
        </Field>
        <Field label="Nouveau mot de passe (8 caractères minimum)" error={errors.newPassword?.message}>
          <input
            type="password"
            autoComplete="new-password"
            className={inputClass}
            {...register("newPassword", {
              required: "Nouveau mot de passe obligatoire.",
              minLength: { value: 8, message: "8 caractères minimum." },
            })}
          />
        </Field>
        <Field label="Confirmer le nouveau mot de passe" error={errors.confirm?.message}>
          <input
            type="password"
            autoComplete="new-password"
            className={inputClass}
            {...register("confirm", {
              required: "Confirmation obligatoire.",
              validate: (v) => v === getValues("newPassword") || "Les mots de passe ne correspondent pas.",
            })}
          />
        </Field>
        {failure && <Alert>{failure}</Alert>}
        {done && (
          <Alert tone="success">Mot de passe modifié. Vos autres appareils ont été déconnectés.</Alert>
        )}
        <Button type="submit" loading={change.isPending} icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}>
          Modifier le mot de passe
        </Button>
      </form>
    </Card>
  );
};

const SessionSection = () => {
  const logout = useLogout();
  return (
    <Card elevated as="section">
      <SectionHeader as="h2" className="!mb-4" title="Session" />
      <ul className="list-disc pl-5 space-y-1 text-sm text-ink-muted mb-4">
        <li>Changer de mot de passe déconnecte vos autres appareils.</li>
        <li>Une connexion sur un nouvel appareil remplace la session précédente.</li>
      </ul>
      <Button
        variant="secondary"
        loading={logout.isPending}
        icon={<LogOut className="w-4 h-4" aria-hidden="true" />}
        onClick={() => logout.mutate()}
      >
        Se déconnecter
      </Button>
    </Card>
  );
};

/**
 * Aide et modération : accès retirés du menu « Mon compte » (finitions UX), conservés ici.
 * Décisions de modération et signalements déposés (/moderation), historique des notifications.
 */
const HelpSection = () => (
  <Card as="section" id="aide" aria-labelledby="aide-title">
    <h2 id="aide-title" className="text-lg font-semibold text-ink mb-3">
      Aide et modération
    </h2>
    <ul className="space-y-1">
      <li>
        <Link to="/moderation" className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" data-cy="settings-moderation">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          Modération et signalements
        </Link>
      </li>
      <li>
        <Link to="/mes-notifications" className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          <Bell className="h-4 w-4" aria-hidden="true" />
          Toutes mes notifications
        </Link>
      </li>
    </ul>
  </Card>
);

/** Paramètres du compte : adresse e-mail, mot de passe, notifications, lieux, accueil, confidentialité, session, suppression (/parametres). */
const SettingsPage = () => (
  <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
    <SectionHeader
      title="Paramètres du compte"
      actions={
        <Link to="/profile-benevole/ProfileMain" className={buttonClasses({ variant: "secondary", size: "sm" })}>
          <UserRound className="w-4 h-4" aria-hidden="true" />
          Mon profil
        </Link>
      }
    />
    <EmailSection />
    <PasswordSection />
    <NotificationPreferencesSection />
    <ChatPreferencesSection />
    <PlacesSection />
    <HomePreferencesSection />
    <PrivacySection />
    <AccessibilitySettingsSection />
    <HelpSection />
    <SessionSection />
    <DeleteAccountSection />
  </div>
);

export default SettingsPage;
