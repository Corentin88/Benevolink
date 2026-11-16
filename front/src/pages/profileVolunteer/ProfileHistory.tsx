import { Link } from "react-router";
import { CalendarDays, History } from "lucide-react";
import Alert from "../../components/ui/Alert";
import Badge, { type BadgeTone } from "../../components/ui/Badge";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import EmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import SectionHeader from "../../components/ui/SectionHeader";
import type { Mission } from "../../interfaces/Account";
import { useMyMissions } from "../../services/hooks/use-account.service";
import { getApiErrorMessage } from "../../services/utils/api-error";

const STATUS: Record<Mission["taskStatus"], { label: string; tone: BadgeTone }> = {
  in_progress: { label: "En cours", tone: "info" },
  done: { label: "Terminée", tone: "brand" },
  canceled: { label: "Annulée", tone: "danger" },
};

const formatRange = (start: string, end: string) => {
  const fmt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
  return `${fmt.format(new Date(start))} – ${fmt.format(new Date(end))}`;
};

const MissionList = ({ title, missions, empty }: { title: string; missions: Mission[]; empty: string }) => (
  <section className="space-y-3">
    <SectionHeader as="h2" className="!mb-0" title={title} />
    {missions.length === 0 ? (
      <p className="text-sm text-ink-muted">{empty}</p>
    ) : (
      <ul className="space-y-3">
        {missions.map((m) => {
          const status = STATUS[m.taskStatus];
          return (
            <Card as="li" key={`${m.taskId}-${m.assignedAt}`} elevated interactive>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-ink break-words">{m.taskName}</p>
                  <p className="text-sm text-ink-muted break-words">
                    <Link
                      to={`/event/${m.event.id}`}
                      className="text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded"
                    >
                      {m.event.name}
                    </Link>
                    {m.organization ? ` · ${m.organization.name}` : ""}
                  </p>
                </div>
                <Badge tone={status.tone} dot>
                  {status.label}
                </Badge>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-ink-subtle mt-2">
                <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                {formatRange(m.start, m.end)}
              </p>
            </Card>
          );
        })}
      </ul>
    )}
  </section>
);

/** Onglet « Historique » : missions réellement affectées au bénévole. */
const ProfileHistory = () => {
  const { data, isLoading, isError, error, refetch } = useMyMissions();

  if (isLoading) return <LoadingState label="Chargement de vos missions…" />;
  if (isError || !data) {
    return (
      <div className="w-full max-w-2xl space-y-3">
        <Alert>{getApiErrorMessage(error, "Impossible de charger votre historique.")}</Alert>
        <Button variant="secondary" onClick={() => refetch()}>
          Réessayer
        </Button>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="w-full max-w-2xl">
        <EmptyState
          title="Aucune mission pour le moment"
          description="Vos missions apparaîtront ici dès qu'un organisateur vous aura affecté à une tâche."
          icon={<History className="w-8 h-8" />}
          action={{ label: "Découvrir les événements", to: "/" }}
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-2xl space-y-6">
      <MissionList title="À venir" missions={data.filter((m) => m.upcoming)} empty="Aucune mission à venir." />
      <MissionList title="Passées" missions={data.filter((m) => !m.upcoming)} empty="Aucune mission passée." />
    </div>
  );
};

export default ProfileHistory;
