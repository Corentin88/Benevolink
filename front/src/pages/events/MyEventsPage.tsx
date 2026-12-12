import { useState } from "react";
import { Link } from "react-router";
import { CalendarDays, CalendarPlus, ClipboardCheck, MapPin, MessageCircle, Pencil, Users } from "lucide-react";
import PendingTransfersSection from "../../components/chat/PendingTransfersSection";
import { useIsOrganizationMember } from "../../services/hooks/use-account.service";
import PageHeader from "../../components/Header";
import EventStatusBadge from "../../components/events/EventStatusBadge";
import Badge from "../../components/ui/Badge";
import Card from "../../components/ui/Card";
import FilterChips from "../../components/ui/FilterChips";
import UiEmptyState from "../../components/ui/EmptyState";
import LoadingState from "../../components/ui/LoadingState";
import Alert from "../../components/ui/Alert";
import { buttonClasses } from "../../components/ui/button.styles";
import type { EventStatus, ManagedEvent } from "../../interfaces/Event";
import { useManagedEvents } from "../../services/hooks/use-event.service";
import { formatEventRange } from "../../utils/event-time";

type StatusFilter = "all" | EventStatus;

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "draft", label: "Brouillons" },
  { value: "published", label: "Publiés" },
  { value: "in_progress", label: "En cours" },
  { value: "end", label: "Clôturés" },
  { value: "cancelled", label: "Annulés" },
];

const fieldClasses =
  "bg-surface border border-line-strong rounded-xl px-3 py-2 text-sm text-ink focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30";

const EventRow = ({ event }: { event: ManagedEvent }) => {
  // Délégué (co-organisateur) : pas de modification ni de publication, réservées aux membres
  const delegate = event.access === "delegate";
  const editable = !delegate && ["draft", "published", "in_progress"].includes(event.status);
  const cover = event.media_association[0]?.url;
  const c = event.applicationCounts;
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  return (
    <Card as="article" flush className="flex flex-col sm:flex-row">
      <div className="sm:w-44 h-32 sm:h-auto bg-brand-50 shrink-0">
        {cover ? (
          <img src={cover} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-brand-600">
            <CalendarDays className="w-8 h-8" aria-hidden="true" />
          </div>
        )}
      </div>
      <div className="flex-1 p-4 sm:p-5 flex flex-col gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <EventStatusBadge status={event.status} />
          {delegate && <Badge tone="info">Délégué</Badge>}
          {event.organization && <span className="text-xs text-ink-subtle">{event.organization.name}</span>}
        </div>
        <h2 className="text-base font-semibold text-ink truncate">{event.name || "Brouillon sans titre"}</h2>
        <div className="flex flex-col gap-1 text-sm text-ink-muted">
          <span className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 shrink-0" aria-hidden="true" />
            {formatEventRange(event.start, event.end, event.timezone)}
          </span>
          {event.address?.city && (
            <span className="flex items-center gap-2">
              <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
              {event.address.city}
            </span>
          )}
          <span className="flex items-center gap-2">
            <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
            {event.numberOfVolunteer} / {event.maxVolunteer} bénévoles · {event.task?.length ?? 0} tâche
            {(event.task?.length ?? 0) > 1 ? "s" : ""}
          </span>
        </div>
        {c && c.toDecide + c.waitlisted + c.offered + c.withdrawalsToReview > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label="À traiter">
            {c.toDecide > 0 && (
              <Badge tone="warning" dot>
                {plural(c.toDecide, "candidature à décider", "candidatures à décider")}
              </Badge>
            )}
            {c.offered > 0 && <Badge tone="info">{plural(c.offered, "place proposée", "places proposées")}</Badge>}
            {c.waitlisted > 0 && <Badge tone="neutral">{c.waitlisted} en liste d'attente</Badge>}
            {c.withdrawalsToReview > 0 && (
              <Badge tone="violet">{plural(c.withdrawalsToReview, "désistement à examiner", "désistements à examiner")}</Badge>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2 mt-2">
          <Link to={`/event/${event.id}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
            {event.status === "draft" ? "Prévisualiser" : "Voir la fiche"}
          </Link>
          {event.status !== "draft" && (
            <Link
              to={`/event/${event.id}/candidatures`}
              className={buttonClasses({ variant: c?.toDecide ? "primary" : "secondary", size: "sm" })}
            >
              <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Gérer les candidatures
            </Link>
          )}
          <Link to={`/mes-conversations?event=${event.id}`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
            Conversation
          </Link>
          {editable && (
            <Link to={`/event/${event.id}/edit`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              Modifier
            </Link>
          )}
        </div>
      </div>
    </Card>
  );
};

/** « Mes événements » : événements des associations possédées ou gérées, tous statuts. */
const MyEventsPage = () => {
  const [status, setStatus] = useState<StatusFilter>("all");
  const isMember = useIsOrganizationMember();
  const [organizationId, setOrganizationId] = useState<number | undefined>(undefined);
  const { data, isLoading, isError } = useManagedEvents({
    status: status === "all" ? undefined : status,
    organizationId,
  });

  const counts = data?.counts;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  const options = FILTERS.map((f) => ({
    ...f,
    count: counts ? (f.value === "all" ? total : counts[f.value]) : undefined,
  }));

  return (
    <div className="min-h-full">
      <PageHeader
        title="Mes événements"
        subtitle="Brouillons, événements publiés et historique de vos associations"
        maxWidth="max-w-5xl"
        backButton={{ fallbackTo: "/", label: "Retour" }}
        action={
          isMember
            ? {
                label: "Créer un événement",
                to: "/event/create",
                className: buttonClasses({ variant: "primary", size: "lg", className: "mt-3 sm:mt-0 shadow-card" }),
                icon: <CalendarPlus className="w-5 h-5" aria-hidden="true" />,
              }
            : undefined
        }
      />

      <section aria-label="Liste de mes événements" className="max-w-5xl mx-auto px-4 py-6 sm:px-6 flex flex-col gap-5">
        <PendingTransfersSection />

        <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:justify-between">
          <FilterChips label="Filtrer par statut" options={options} value={status} onChange={setStatus} />
          {(data?.organizations.length ?? 0) > 1 && (
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Association
              <select
                className={fieldClasses}
                value={organizationId ?? ""}
                onChange={(e) => setOrganizationId(e.target.value ? Number(e.target.value) : undefined)}
              >
                <option value="">Toutes</option>
                {data?.organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {isLoading ? (
          <LoadingState label="Chargement de vos événements…" />
        ) : isError ? (
          <Alert>Impossible de charger vos événements. Réessayez plus tard.</Alert>
        ) : !data || data.events.length === 0 ? (
          <UiEmptyState
            icon={<CalendarDays className="w-8 h-8" />}
            title={status === "all" ? "Aucun événement" : "Aucun événement dans cette catégorie"}
            description={
              status === "all"
                ? "Créez un premier brouillon : il restera privé jusqu'à sa publication."
                : "Changez de filtre pour retrouver vos autres événements."
            }
            action={status === "all" && isMember ? { label: "Créer un événement", to: "/event/create" } : undefined}
          />
        ) : (
          <ul className="flex flex-col gap-4">
            {data.events.map((event) => (
              <li key={event.id}>
                <EventRow event={event} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default MyEventsPage;
