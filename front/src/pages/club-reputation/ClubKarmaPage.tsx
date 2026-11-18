import { Gauge } from "lucide-react";
import KarmaEntryRow from "../../components/engagement/KarmaEntryRow";
import KarmaGauge from "../../components/engagement/KarmaGauge";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import UiEmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { useClubKarma, useClubKarmaHistory } from "../../services/hooks/use-organization-reputation.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { signed } from "../../utils/engagement";
import { useReputationClub } from "./reputation-context";

/** Karma associatif : solde, barème fourni par l'API et registre paginé des mouvements réels. */
export default function ClubKarmaPage() {
  const club = useReputationClub();
  const karma = useClubKarma(club.id);
  const history = useClubKarmaHistory(club.id);

  if (karma.isPending || history.isPending) return <LoadingState label="Chargement du karma…" />;
  const error = karma.error ?? history.error;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger le karma de l'association.")}</Alert>;

  const { balance, scale } = karma.data!;
  const entries = history.data!.pages.flatMap((p) => p.items);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-1">
        <Card elevated>
          <h2 className="font-semibold text-ink mb-3">Solde actuel</h2>
          <KarmaGauge balance={balance} scale={scale} />
        </Card>
        <Card>
          <h2 className="font-semibold text-ink mb-2">Comment le karma évolue</h2>
          <ul className="space-y-1.5 text-sm text-ink-muted">
            <li className="flex justify-between gap-3">
              <span>Événement réalisé (clôturé, au moins une participation validée)</span>
              <span className="font-medium text-ink tabular-nums">{signed(scale.rules.eventCompleted)}</span>
            </li>
            <li className="flex justify-between gap-3">
              <span>Création ou publication d'un événement</span>
              <span className="font-medium text-ink tabular-nums">0</span>
            </li>
          </ul>
          <p className="text-xs text-ink-subtle mt-3">
            Chaque association démarre à {scale.initial}. Le score reste entre {scale.min} et {scale.max} : au-delà, le
            mouvement est limité. Aucune pénalité n'est appliquée à l'association. Si une présence est corrigée et que
            l'événement n'est plus éligible, le gain est compensé. Les avis des bénévoles n'ont aucun effet sur le karma.
          </p>
        </Card>
      </div>

      <section aria-label="Historique des mouvements" className="lg:col-span-2">
        <SectionHeader as="h2" title="Historique" className="mb-4" />
        {entries.length === 0 ? (
          <UiEmptyState
            icon={<Gauge className="w-8 h-8" />}
            title="Aucun mouvement pour l'instant"
            description={`Le karma est à son capital de départ (${scale.initial}). Il évoluera avec les événements réalisés.`}
          />
        ) : (
          <>
            <ul className="space-y-2">
              {entries.map((e) => (
                <KarmaEntryRow key={e.id} entry={e} />
              ))}
            </ul>
            {history.hasNextPage && (
              <div className="flex justify-center mt-4">
                <Button variant="secondary" loading={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
                  Afficher plus
                </Button>
              </div>
            )}
            {history.isFetchNextPageError && (
              <Alert className="mt-3">{getApiErrorMessage(history.error, "Chargement impossible.")}</Alert>
            )}
          </>
        )}
      </section>
    </div>
  );
}
