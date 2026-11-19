import { useId, useState } from "react";
import { MessagesSquare } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { Toggle } from "./NotificationPreferencesSection";
import { useChatPreferences, useUpdateChatPreferences } from "../../services/hooks/use-chat.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import type { ChatPreferences, DigestFrequency } from "../../interfaces/Chat";

const DIGEST_OPTIONS: { value: DigestFrequency; label: string }[] = [
  { value: "never", label: "Jamais" },
  { value: "hourly", label: "Toutes les heures" },
  { value: "daily", label: "Chaque jour" },
  { value: "weekly", label: "Chaque semaine" },
];

/** Préférences des conversations d'événement : présence, e-mails de mention et de réponse, récapitulatif. */
const ChatPreferencesSection = () => {
  const { data: prefs, isLoading, isError, error, refetch } = useChatPreferences();
  const update = useUpdateChatPreferences();
  const [pending, setPending] = useState<keyof ChatPreferences | null>(null);
  const [saved, setSaved] = useState(false);
  const digestId = useId();

  const set = (patch: Partial<ChatPreferences>, key: keyof ChatPreferences) => {
    setPending(key);
    setSaved(false);
    update.mutate(patch, { onSuccess: () => setSaved(true), onSettled: () => setPending(null) });
  };

  return (
    <Card elevated as="section" id="conversations" className="scroll-mt-20">
      <SectionHeader as="h2" className="!mb-4" title="Conversations" />
      {isLoading ? (
        <LoadingState label="Chargement des préférences…" className="py-6" />
      ) : isError || !prefs ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(error, "Impossible de charger vos préférences de conversation.")}</Alert>
          <Button variant="secondary" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <fieldset>
            <legend className="flex items-center gap-2 text-sm font-semibold text-ink">
              <MessagesSquare className="w-4 h-4 text-brand-600" aria-hidden="true" />
              Présence et e-mails
            </legend>
            <div className="divide-y divide-line">
              <Toggle
                label="Masquer mon statut en ligne"
                hint="Les autres participants ne voient plus si vous êtes en ligne, absent ou hors ligne."
                checked={prefs.hidePresence}
                busy={pending === "hidePresence"}
                onChange={(v) => set({ hidePresence: v }, "hidePresence")}
              />
              <Toggle
                label="E-mail quand un bénévole me mentionne"
                hint="Les mentions de l'équipe de l'événement, les annonces et les messages épinglés vous sont toujours envoyés."
                checked={prefs.mentionEmail}
                busy={pending === "mentionEmail"}
                onChange={(v) => set({ mentionEmail: v }, "mentionEmail")}
              />
              <Toggle
                label="E-mail pour les réponses directes à mes messages"
                hint="Désactivé par défaut."
                checked={prefs.replyEmail}
                busy={pending === "replyEmail"}
                onChange={(v) => set({ replyEmail: v }, "replyEmail")}
              />
            </div>
          </fieldset>

          <div>
            <label htmlFor={digestId} className="block text-sm font-semibold text-ink">
              Récapitulatif des messages non lus
            </label>
            <p className="text-xs text-ink-muted mt-1 mb-2">
              Un e-mail regroupe les messages que vous n&apos;avez pas lus. Les conversations en silencieux n&apos;y figurent pas.
            </p>
            <select
              id={digestId}
              value={prefs.digest}
              disabled={pending === "digest"}
              onChange={(event) => set({ digest: event.target.value as DigestFrequency }, "digest")}
              className="h-10 w-full sm:w-64 rounded-xl border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            >
              {DIGEST_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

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

export default ChatPreferencesSection;
