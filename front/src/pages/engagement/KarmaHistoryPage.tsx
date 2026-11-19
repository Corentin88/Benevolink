import { Gauge } from "lucide-react";
import KarmaEntryRow from "../../components/engagement/KarmaEntryRow";
import KarmaGauge from "../../components/engagement/KarmaGauge";
import Alert from "../../components/ui/Alert";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import UiEmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import { useMyKarma, useMyKarmaHistory } from "../../services/hooks/use-engagement.service";
import { getApiErrorMessage } from "../../services/utils/api-error";
import { signed } from "../../utils/engagement";

export default function KarmaHistoryPage() {
  const karma = useMyKarma();
  const history = useMyKarmaHistory();

  if (karma.isPending || history.isPending) return <LoadingState label="Chargement de votre karma…" />;
  const error = karma.error ?? history.error;
  if (error) return <Alert>{getApiErrorMessage(error, "Impossible de charger votre karma.")}</Alert>;

  const { balance, scale } = karma.data!;
  const { rules } = scale;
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
              <span>Participation validée (une par événement)</span>
              <span className="font-medium text-ink tabular-nums">{signed(rules.participation)}</span>
            </li>
            <li className="flex justify-between gap-3">
              <span>Remplacement de dernière minute réalisé</span>
              <span className="font-medium text-ink tabular-nums">{signed(rules.lateReplacement)}</span>
            </li>
            <li className="flex justify-between gap-3">
              <span>Désistement tardif retenu</span>
              <span className="font-medium text-ink tabular-nums">{signed(rules.lateWithdrawal)}</span>
            </li>
            <li className="flex justify-between gap-3">
              <span>Absence non justifiée</span>
              <span className="font-medium text-ink tabular-nums">{signed(rules.noShow)}</span>
            </li>
          </ul>
          <p className="text-xs text-ink-subtle mt-3">
            Chaque compte démarre à {scale.initial}. Le score reste entre {scale.min} et {scale.max} : au-delà, le
            mouvement est limité. Une décision corrigée par l'association est compensée, comme si le mouvement
            n'avait jamais eu lieu. Les évaluations n'ont aucun effet sur le karma.
          </p>
        </Card>
      </div>

      <section aria-label="Historique des mouvements" className="lg:col-span-2">
        <SectionHeader as="h2" title="Historique" className="mb-4" />
        {entries.length === 0 ? (
          <UiEmptyState
            icon={<Gauge className="w-8 h-8" />}
            title="Aucun mouvement pour l'instant"
            description={`Votre karma est à son capital de départ (${scale.initial}). Il évoluera avec vos participations validées.`}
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
