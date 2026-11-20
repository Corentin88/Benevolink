import { useEffect, useId, useState } from "react";
import { useLocation } from "react-router";
import { BellRing, Lock } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import type { NotificationPreferences } from "../../interfaces/Notification";
import { useAccount } from "../../services/hooks/use-account.service";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "../../services/hooks/use-notification.service";
import { getApiErrorMessage } from "../../services/utils/api-error";

type Key = keyof NotificationPreferences;

/** Interrupteur accessible (case à cocher `role="switch"`), enregistré immédiatement. */
export const Toggle = ({
  label,
  hint,
  checked,
  disabled,
  busy,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  busy?: boolean;
  onChange: (value: boolean) => void;
}) => {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <label htmlFor={id} className={`min-w-0 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
        <span className="block text-sm font-medium text-ink">{label}</span>
        <span id={`${id}-hint`} className="block text-xs text-ink-muted mt-0.5">
          {hint}
        </span>
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="toggle toggle-sm toggle-success mt-0.5 shrink-0"
        checked={checked}
        disabled={disabled || busy}
        aria-checked={checked}
        aria-busy={busy || undefined}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
};

const ALWAYS_ON = [
  {
    title: "Sécurité et compte",
    text: "Vérification d'adresse, récupération du compte, changement de mot de passe ou d'adresse.",
  },
  {
    title: "Vos engagements",
    text: "Candidature acceptée ou refusée, place proposée, changement d'horaire à confirmer, annulation, décision sur une présence. Pour les organisateurs : désistements tardifs et demandes à examiner.",
  },
  {
    title: "Vos associations",
    text: "Invitations, transferts de propriété, suspension ou levée de suspension.",
  },
];

/** Préférences de notification (lot 5c) : seuls les envois facultatifs sont réglables. */
const NotificationPreferencesSection = () => {
  const { data: prefs, isLoading, isError, error, refetch } = useNotificationPreferences();
  const { data: account } = useAccount();
  const update = useUpdateNotificationPreferences();
  const [pending, setPending] = useState<Key | null>(null);
  const [saved, setSaved] = useState(false);
  const { hash } = useLocation();

  // Lien « Préférences » de /mes-notifications : section amenée à l'écran une fois chargée
  useEffect(() => {
    if (hash === "#notifications" && prefs) document.getElementById("notifications")?.scrollIntoView({ block: "start" });
  }, [hash, prefs]);

  const set = (key: Key, value: boolean) => {
    setPending(key);
    setSaved(false);
    update.mutate(
      { [key]: value },
      {
        onSuccess: () => setSaved(true),
        onSettled: () => setPending(null),
      },
    );
  };

  return (
    <Card elevated as="section" id="notifications" className="scroll-mt-20">
      <SectionHeader as="h2" className="!mb-4" title="Notifications" />
      {isLoading ? (
        <LoadingState label="Chargement des préférences…" className="py-6" />
      ) : isError || !prefs ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(error, "Impossible de charger vos préférences de notification.")}</Alert>
          <Button variant="secondary" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          {account && !account.emailVerified && (
            <Alert tone="warning">
              Votre adresse n&apos;est pas vérifiée : aucun e-mail de notification ne vous est envoyé tant
              qu&apos;elle ne l&apos;est pas. Les notifications restent visibles dans la cloche.
            </Alert>
          )}

          <div className="rounded-xl bg-surface-muted p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Lock className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
              Toujours actives
            </p>
            <p className="text-xs text-ink-muted mt-1 mb-3">
              Ces notifications concernent votre sécurité ou un engagement en cours : elles ne peuvent pas être
              désactivées. Elles s&apos;affichent dans la cloche et sont envoyées par e-mail à une adresse vérifiée.
            </p>
            <ul className="space-y-2">
              {ALWAYS_ON.map((item) => (
                <li key={item.title} className="text-sm">
                  <span className="font-medium text-ink">{item.title} — </span>
                  <span className="text-ink-muted">{item.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <fieldset>
            <legend className="flex items-center gap-2 text-sm font-semibold text-ink">
              <BellRing className="w-4 h-4 text-brand-600" aria-hidden="true" />
              Rappels
            </legend>
            <p className="text-xs text-ink-muted mt-1">
              Les rappels restent toujours visibles dans la cloche ; vous choisissez s&apos;ils partent aussi par e-mail.
            </p>
            <div className="divide-y divide-line">
              <Toggle
                label="Rappel de mission par e-mail"
                hint="Environ 24 heures avant le début de chaque mission confirmée."
                checked={prefs.missionReminderEmail}
                busy={pending === "missionReminderEmail"}
                onChange={(v) => set("missionReminderEmail", v)}
              />
              <Toggle
                label="Rappel de place proposée par e-mail"
                hint="Une heure avant l'expiration d'une place qui vous est proposée depuis une liste d'attente."
                checked={prefs.offerReminderEmail}
                busy={pending === "offerReminderEmail"}
                onChange={(v) => set("offerReminderEmail", v)}
              />
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold text-ink">Informations facultatives</legend>
            <p className="text-xs text-ink-muted mt-1">
              Nouvelle candidature reçue, réponse d&apos;un bénévole à un changement d&apos;horaire, vérification de
              l&apos;association. Les pages de gestion affichent toujours ces éléments.
            </p>
            <div className="divide-y divide-line">
              <Toggle
                label="Dans la cloche"
                hint="Désactivé : ni notification interne ni e-mail pour ces informations."
                checked={prefs.infoInApp}
                busy={pending === "infoInApp"}
                onChange={(v) => set("infoInApp", v)}
              />
              <Toggle
                label="Par e-mail"
                hint={
                  prefs.infoInApp
                    ? "Un e-mail pour chaque information."
                    : "Indisponible tant que ces informations sont masquées dans la cloche."
                }
                checked={prefs.infoInApp && prefs.infoEmail}
                disabled={!prefs.infoInApp}
                busy={pending === "infoEmail"}
                onChange={(v) => set("infoEmail", v)}
              />
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold text-ink">Favoris et associations suivies</legend>
            <p className="text-xs text-ink-muted mt-1">
              Ces notifications vous préviennent, dans la cloche, de ce qui concerne vos favoris et les associations que
              vous suivez. Suivre une association n&apos;est pas adhérer. Les e-mails ne partent que si vous les activez.
            </p>
            <div className="divide-y divide-line">
              <Toggle
                label="Publication d'une association suivie"
                hint="Un nouvel événement publié par une association que vous suivez."
                checked={prefs.followedPublication}
                busy={pending === "followedPublication"}
                onChange={(v) => set("followedPublication", v)}
              />
              <Toggle
                label="Place disponible sur un favori"
                hint="Une place se libère sur un événement ou une mission de vos favoris."
                checked={prefs.favoriteSeat}
                busy={pending === "favoriteSeat"}
                onChange={(v) => set("favoriteSeat", v)}
              />
              <Toggle
                label="Changement sur un favori"
                hint="Horaire modifié, événement annulé ou mission supprimée."
                checked={prefs.favoriteChange}
                busy={pending === "favoriteChange"}
                onChange={(v) => set("favoriteChange", v)}
              />
              <Toggle
                label="Rappel de favori"
                hint="Un rappel dans la cloche avant le début d'un événement mis en favori."
                checked={prefs.favoriteReminder}
                busy={pending === "favoriteReminder"}
                onChange={(v) => set("favoriteReminder", v)}
              />
              <Toggle
                label="Recevoir ces informations par e-mail"
                hint="Un e-mail pour chacune de ces notifications activées ci-dessus."
                checked={prefs.discoveryEmail}
                busy={pending === "discoveryEmail"}
                onChange={(v) => set("discoveryEmail", v)}
              />
            </div>
          </fieldset>

          <div aria-live="polite" className="min-h-5">
            {update.isError ? (
              <Alert>{getApiErrorMessage(update.error, "Préférence non enregistrée. Réessayez.")}</Alert>
            ) : (
              saved && <p className="text-xs text-brand-700">Préférence enregistrée.</p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
};

export default NotificationPreferencesSection;
