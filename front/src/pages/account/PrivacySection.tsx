import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Eraser, EyeOff } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import {
  useClearSearchHistory,
  useDiscoveryPreferences,
  useUpdateDiscoveryPreferences,
} from "../../services/hooks/use-personal-space.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { Toggle } from "./NotificationPreferencesSection";

/** « Confidentialité » (lot 8) : historique de recherche, mémorisation des filtres, informations de conservation. */
const PrivacySection = () => {
  const { data: prefs, isLoading, isError, error, refetch } = useDiscoveryPreferences();
  const update = useUpdateDiscoveryPreferences();
  const clear = useClearSearchHistory();
  const [confirmOff, setConfirmOff] = useState(false);
  const [cleared, setCleared] = useState(false);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash === "#confidentialite" && prefs) document.getElementById("confidentialite")?.scrollIntoView({ block: "start" });
  }, [hash, prefs]);

  return (
    <Card elevated as="section" id="confidentialite" className="scroll-mt-20">
      <SectionHeader as="h2" className="!mb-4" title="Confidentialité" />
      {isLoading ? (
        <LoadingState label="Chargement de vos préférences…" className="py-6" />
      ) : isError || !prefs ? (
        <div className="space-y-3">
          <Alert>{getApiErrorMessage(error, "Impossible de charger vos préférences de confidentialité.")}</Alert>
          <Button variant="secondary" onClick={() => refetch()}>
            Réessayer
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="divide-y divide-line">
            <Toggle
              label="Historique de recherche"
              hint="Retient vos dernières recherches pour les proposer à la saisie. Désactivé : l'historique existant est effacé."
              checked={prefs.searchHistory}
              busy={update.isPending && update.variables?.searchHistory !== undefined}
              onChange={(v) => (v ? update.mutate({ searchHistory: true }) : setConfirmOff(true))}
            />
            <Toggle
              label="Mémoriser mes filtres"
              hint="Retrouvez vos derniers filtres de recherche d'une visite à l'autre."
              checked={prefs.rememberFilters}
              busy={update.isPending && update.variables?.rememberFilters !== undefined}
              onChange={(v) => update.mutate({ rememberFilters: v })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              icon={<Eraser className="w-4 h-4" aria-hidden="true" />}
              loading={clear.isPending}
              onClick={() => {
                setCleared(false);
                clear.mutate(undefined, { onSuccess: () => setCleared(true) });
              }}
            >
              Effacer l&apos;historique
            </Button>
            <p aria-live="polite" className="text-xs text-brand-700">
              {cleared ? "Historique effacé." : ""}
            </p>
          </div>
          {(update.isError || clear.isError) && (
            <Alert>{getApiErrorMessage(update.error ?? clear.error, "Action impossible. Réessayez.")}</Alert>
          )}

          <div className="rounded-xl bg-surface-muted p-4 space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <EyeOff className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
              Ce qui reste privé
            </p>
            <ul className="list-disc pl-5 space-y-1 text-sm text-ink-muted">
              <li>Vos favoris, associations suivies, recherches enregistrées, lieux et position sont privés.</li>
              <li>L&apos;organisateur d&apos;un événement ne voit jamais vos préférences ni vos favoris.</li>
              <li>
                La position de votre navigateur n&apos;est utilisée qu&apos;à votre demande (« Me localiser ») et n&apos;est
                jamais enregistrée.
              </li>
              <li>
                Le fournisseur des fonds de carte reçoit votre adresse IP et la zone de carte consultée, comme pour toute
                carte en ligne.
              </li>
            </ul>
            <p className="text-sm font-semibold text-ink">Durées de conservation</p>
            <ul className="list-disc pl-5 space-y-1 text-sm text-ink-muted">
              <li>Historique de recherche : 10 dernières recherches, 90 jours au plus.</li>
              <li>Favoris, associations suivies, recherches enregistrées et lieux : jusqu&apos;à ce que vous les retiriez ou que vous supprimiez votre compte.</li>
              <li>Recommandations de l&apos;accueil : mises en cache 15 minutes.</li>
            </ul>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOff}
        title="Désactiver l'historique ?"
        message="Votre historique de recherche actuel sera effacé. Vous pourrez le réactiver à tout moment."
        confirmLabel="Désactiver et effacer"
        tone="danger"
        loading={update.isPending}
        onCancel={() => setConfirmOff(false)}
        onConfirm={() => update.mutate({ searchHistory: false }, { onSettled: () => setConfirmOff(false) })}
      />
    </Card>
  );
};

export default PrivacySection;
